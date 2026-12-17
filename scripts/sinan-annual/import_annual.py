#!/usr/bin/env python3
"""Importa agregados anuais SINAN (2019-2026); dry-run por padrão."""
from __future__ import annotations
import argparse, csv, hashlib, io, json, os, re, shutil, sys, tempfile, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.error import HTTPError
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

YEARS=tuple(range(2019,2027))
UF={"11":"RO","12":"AC","13":"AM","14":"RR","15":"PA","16":"AP","17":"TO","21":"MA","22":"PI","23":"CE","24":"RN","25":"PB","26":"PE","27":"AL","28":"SE","29":"BA","31":"MG","32":"ES","33":"RJ","35":"SP","41":"PR","42":"SC","43":"RS","50":"MS","51":"MT","52":"GO","53":"DF"}
UF_INV={v:k for k,v in UF.items()}
FIELDS={"TP_NOT","ID_AGRAVO","DT_NOTIFIC","NU_ANO","SG_UF","ID_MN_RESI","CLASSI_FIN","CRITERIO","NDUPLIC_N"}
SOURCES={
 "dengue":{"package":"arboviroses-dengue","folder":"Dengue","prefix":"DENGBR","title":"Sinan Online — Dengue","url":"https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue","agravos":{"A90"},"discarded":{"5"},"confirmed":{"10","11","12"}},
 "chikungunya":{"package":"arboviroses-febre-de-chikungunya","folder":"Chikungunya","prefix":"CHIKBR","title":"Sinan Online — Febre de Chikungunya","url":"https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya","agravos":{"A920"},"discarded":{"5"},"confirmed":{"13"}},
 "zika":{"package":"arboviroses-zika-virus","folder":"Zikavirus","prefix":"ZIKABR","title":"Sinan Net — Zika Vírus","url":"https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus","agravos":{"A928"},"discarded":{"2"},"confirmed":{"1"}},
}
FORMATS={"parquet":0,"csv":1,"json":2,"xml":3}
UA="AcolheSUS-SINAN-Annual/1.0"

def get_json(url):
 req=urllib.request.Request(url,headers={"User-Agent":UA,"Accept":"application/json"})
 with urllib.request.urlopen(req,timeout=90) as r: return json.load(r)

def clean(v):
 if v is None: return ""
 s=str(v).replace("\ufeff","").strip()
 return re.sub(r"\.0+$","",s) if re.fullmatch(r"\d+\.0+",s) else s

def agravo(v): return re.sub(r"[^A-Z0-9]","",clean(v).upper())
def uf_code(v):
 v=clean(v).upper()
 return v if v in UF else UF_INV.get(v)

def notification_date(v):
 s=clean(v)
 for fmt in ("%Y-%m-%d","%d/%m/%Y","%Y%m%d","%d-%m-%Y"):
  try: return datetime.strptime(s[:10] if fmt=="%Y-%m-%d" else s,fmt).date()
  except ValueError: pass
 try: return datetime.fromisoformat(s.replace("Z","+00:00")).date()
 except ValueError: return None

def s3_candidate(disease, year, fmt):
 cfg=SOURCES[disease]
 suffix=f"{cfg['prefix']}{str(year)[-2:]}.{fmt}.zip"
 return {
  "name":f"{cfg['title']} - {year}",
  "url":f"https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/SINAN/{cfg['folder']}/{fmt}/{suffix}",
  "format":fmt,
 }

def probe_s3_resource(candidate):
 url=candidate["url"]
 for method in ("HEAD","GET"):
  headers={"User-Agent":"Mozilla/5.0 (compatible; AcolheSUS/1.0)","Accept":"*/*"}
  if method=="GET": headers["Range"]="bytes=0-0"
  request=urllib.request.Request(url,headers=headers,method=method)
  try:
   with urllib.request.urlopen(request,timeout=18) as response:
    if response.status not in (200,206): return None
    item=dict(candidate)
    item["last_modified"]=response.headers.get("Last-Modified")
    return item
  except HTTPError as error:
   if error.code==404: return None
   if error.code in (403,405,501) and method=="HEAD": continue
   if error.code in (403,405,501): return None
   raise
 return None

def discover_from_s3():
 candidates=[
  (disease,year,fmt,s3_candidate(disease,year,fmt))
  for disease in SOURCES for year in YEARS for fmt in FORMATS
 ]
 found=defaultdict(list); failures=[]
 with ThreadPoolExecutor(max_workers=16) as executor:
  futures={executor.submit(probe_s3_resource,item): (disease,year,fmt)
           for disease,year,fmt,item in candidates}
  for future in as_completed(futures):
   disease,year,fmt=futures[future]
   try:
    item=future.result()
    if item:
     found[(disease,year)].append((FORMATS[fmt],str(item.get("last_modified") or ""),item,fmt))
   except Exception as error:
    failures.append(type(error).__name__)
 result={}
 missing=[]
 for disease in SOURCES:
  result[disease]={}
  for year in YEARS:
   choices=found.get((disease,year),[])
   if not choices:
    missing.append(f"{disease}/{year}")
    continue
   choices.sort(key=lambda item:(item[0],item[1]),reverse=False)
   result[disease][year]=(choices[0][2],choices[0][3])
 if missing:
  suffix=f"; erros de rede: {sorted(set(failures))}" if failures else ""
  raise RuntimeError("Recursos anuais não localizados no armazenamento oficial S3: "+", ".join(missing)+suffix)
 return result

def discover():
 result={}
 try:
  for disease,cfg in SOURCES.items():
   endpoint="https://dadosabertos.saude.gov.br/api/3/action/package_show?"+urllib.parse.urlencode({"id":cfg["package"]})
   payload=get_json(endpoint)
   if not payload.get("success"): raise RuntimeError("Catálogo oficial indisponível: "+cfg["package"])
   by_year=defaultdict(list)
   for item in payload["result"].get("resources",[]):
    resource_url=str(item.get("url") or "")
    if not resource_url.startswith("https://"): continue
    filename_path=urllib.parse.urlparse(resource_url).path.lower()
    name=str(item.get("name") or "")
    match=re.search(cfg["prefix"]+r"(\d{2})",resource_url,re.I)
    if match:
     year=2000+int(match.group(1))
    else:
     year_match=re.search(r"\b(20(?:19|20|21|22|23|24|25|26))\b",name)
     if not year_match: continue
     year=int(year_match.group(1))
    raw_format=clean(item.get("format")).lower()
    fmt=raw_format if raw_format in FORMATS else next(
     (candidate for candidate in FORMATS if f"/{candidate}/" in filename_path
      or re.search(rf"\.{candidate}(?:\.zip)?$",filename_path)),None)
    if year in YEARS and fmt:
     by_year[year].append((FORMATS[fmt],str(item.get("last_modified") or item.get("metadata_modified") or ""),item,fmt))
   result[disease]={}
   for year in YEARS:
    choices=by_year[year]
    if not choices: raise RuntimeError(f"Recurso anual ausente no catálogo: {disease}/{year}")
    best_rank=min(item[0] for item in choices)
    choices=[item for item in choices if item[0]==best_rank]
    choices.sort(key=lambda item:item[1],reverse=True)
    result[disease][year]=(choices[0][2],choices[0][3])
  return result
 except Exception:
  # O portal CKAN pode bloquear clientes automatizados; os objetos S3 são
  # testados diretamente, mantendo a origem oficial e a seleção de formatos.
  return discover_from_s3()

def download(url,path):
 req=urllib.request.Request(url,headers={"User-Agent":UA})
 with urllib.request.urlopen(req,timeout=240) as src,path.open("wb") as dst: shutil.copyfileobj(src,dst,1024*1024)

def extract(path,tmp):
 if not zipfile.is_zipfile(path):
  fmt=path.suffix.lower().lstrip(".")
  if fmt not in FORMATS: raise RuntimeError("Formato não suportado: "+fmt)
  return path,fmt
 with zipfile.ZipFile(path) as z:
  entries=[x for x in z.infolist() if not x.is_dir() and Path(x.filename).suffix.lower().lstrip(".") in FORMATS]
  if len(entries)!=1: raise RuntimeError("ZIP não contém exatamente um arquivo de dados reconhecido.")
  info=entries[0]; out=tmp/Path(info.filename).name
  with z.open(info) as src,out.open("wb") as dst: shutil.copyfileobj(src,dst,1024*1024)
 return out,out.suffix.lower().lstrip(".")

def municipality_reference():
 official="https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome"
 mirror="https://raw.githubusercontent.com/CaiqueDourado/municipios-e-estados-do-brasil/main/raw/enrichment/ibge_localidades_municipios.json"
 try:
  items=get_json(official); endpoint="IBGE API de Localidades"
 except Exception as official_error:
  try:
   items=get_json(mirror); endpoint="espelho público dos dados de Localidades do IBGE (GitHub)"
  except Exception as mirror_error:
   raise RuntimeError(f"Não foi possível obter a referência municipal do IBGE (API: {official_error}; espelho: {mirror_error}).") from mirror_error
 if not isinstance(items,list) or len(items)<5000:
  raise RuntimeError("Referência municipal do IBGE incompleta.")
 return items,endpoint

def crosswalk():
 items,endpoint=municipality_reference()
 candidates=defaultdict(list)
 for item in items:
  code=str(item.get("id",""))
  if re.fullmatch(r"\d{7}",code) and code[:2] in UF: candidates[code[:6]].append((code,code[:2]))
 mapping={k:v[0] for k,v in candidates.items() if len(v)==1}
 direct={str(item.get("id","")):(str(item.get("id","")),str(item.get("id",""))[:2])
         for item in items if re.fullmatch(r"\d{7}",str(item.get("id",""))) and str(item.get("id",""))[:2] in UF}
 if len(mapping)<5000 or len(direct)<5000: raise RuntimeError("Cruzamento IBGE incompleto; interrompendo importação.")
 mapping.update(direct)
 return mapping,{"ibge_municipalities":len(items),"unique_crosswalk_codes":len(direct),"source":"IBGE Localidades","retrieval_endpoint":endpoint}
def empty(): return {"notification_count":0,"probable_cases":0,"confirmed_cases":0,"discarded_cases":0}

def finish(disease,year,aggregates,report):
 records=[]; suppressed=0
 for (level,code),counts in aggregates.items():
  if counts["notification_count"] < 5: suppressed+=1; continue
  state=code if level=="state" else code[:2]
  records.append({"reference_year":year,"reference_period":"annual","territory_level":level,"territory_code":code,
   "dimensions":{"period_type":"annual","period_basis":"notification_year","territory_code_system":"IBGE_UF_2_DIGIT" if level=="state" else "IBGE_7_DIGIT","state_uf":UF[state]},
   "measures":{"cases":counts["probable_cases"],**counts}})
 records.sort(key=lambda x:(x["territory_level"],x["territory_code"]))
 report.update({"published_aggregate_rows":len(records),"suppressed_groups":suppressed})
 return records,report

def csv_chunks(path):
 try: import pandas as pd
 except ImportError as e: raise RuntimeError("Instale pandas para processar CSVs grandes: pip install pandas") from e
 with path.open("rb") as stream: sample=stream.read(65536)
 encoding="utf-8-sig"
 try: sample.decode(encoding)
 except UnicodeDecodeError: encoding="latin-1"
 try: delim=csv.Sniffer().sniff(sample.decode(encoding,errors="replace"),delimiters=",;\t|").delimiter
 except csv.Error: delim=","
 header=pd.read_csv(path,sep=delim,encoding=encoding,nrows=0,dtype=str)
 names={str(c).replace("\ufeff","").strip():c for c in header.columns}
 missing=FIELDS-set(names)
 if missing: raise RuntimeError("Colunas ausentes no CSV: "+", ".join(sorted(missing)))
 for frame in pd.read_csv(path,sep=delim,encoding=encoding,dtype=str,keep_default_na=False,usecols=[names[f] for f in FIELDS],chunksize=100000):
  frame.columns=[str(c).replace("\ufeff","").strip() for c in frame.columns]
  for field in FIELDS: frame[field]=frame[field].astype(str).str.strip().str.replace(r"^(\d+)\.0+$",r"\1",regex=True)
  yield frame

def add_groups(target,frame,level,column):
 grouped=frame[frame[column].ne("")].groupby(column,sort=False).agg(notification_count=("CLASSI_FIN","size"),probable_cases=("_probable","sum"),confirmed_cases=("_confirmed","sum"),discarded_cases=("_discarded","sum"))
 for code,row in grouped.iterrows():
  b=target[(level,str(code))]
  for k in b: b[k]+=int(row[k])

def process_csv(disease,year,path,url,updated,mapping):
 import pandas as pd
 cfg=SOURCES[disease]; totals=defaultdict(empty); diag=defaultdict(int); read=valid=state_only=0
 for df in csv_chunks(path):
  read+=len(df); active=pd.Series(True,index=df.index)
  checks=[("not_individual",df.TP_NOT.eq("2")),("wrong_disease_code",df.ID_AGRAVO.str.upper().str.replace(r"[^A-Z0-9]","",regex=True).isin(cfg["agravos"])),("outside_file_year",df.NU_ANO.eq(str(year)))]
  for name,mask in checks:
   diag[name]+=int((active & ~mask).sum()); active &= mask
  dates=pd.to_datetime(df.DT_NOTIFIC,errors="coerce",format="mixed")
  ok=dates.notna(); diag["invalid_notification_date"]+=int((active & ~ok).sum()); active &= ok
  ok=dates.dt.year.eq(year); diag["notification_year_mismatch"]+=int((active & ~ok).sum()); active &= ok
  ok=df.NDUPLIC_N.ne("2"); diag["duplicates"]+=int((active & ~ok).sum()); active &= ok
  df=df.loc[active].copy()
  if df.empty: continue
  c=df.CLASSI_FIN; criterion=df.CRITERIO
  valid_criterion=criterion.isin({"1","2"})
  df["_discarded"]=c.isin(cfg["discarded"]).astype("int64")
  df["_confirmed"]=(c.isin(cfg["confirmed"]) & valid_criterion).astype("int64")
  df["_probable"]=(1-df["_discarded"]).astype("int64")
  diag["confirmed_classification_without_valid_criterion"]+=int((c.isin(cfg["confirmed"]) & ~valid_criterion).sum())
  diag["criterion_missing"]+=int(criterion.eq("").sum())
  diag["criterion_under_investigation"]+=int(criterion.eq("3").sum())
  diag["criterion_unknown"]+=int((criterion.ne("") & ~criterion.isin({"1","2","3"})).sum())
  diag["classification_missing_included_as_suspected"]+=int(c.eq("").sum())
  diag["other_or_inconclusive_included_as_suspected"]+=int((c.ne("") & ~c.isin(cfg["discarded"]|cfg["confirmed"])).sum())
  df["_uf"]=df.SG_UF.map(uf_code).fillna("")
  df["_municipality"]=df.ID_MN_RESI.map(lambda x:mapping.get(clean(x),("",""))[0] if re.fullmatch(r"\d{6}|\d{7}",clean(x)) else "")
  df["_mapped_uf"]=df.ID_MN_RESI.map(lambda x:mapping.get(clean(x),("",""))[1] if re.fullmatch(r"\d{6}|\d{7}",clean(x)) else "")
  has_code=df.ID_MN_RESI.ne(""); has_municipality=df._municipality.ne("")
  mismatch=has_municipality & df._uf.ne("") & df._uf.ne(df._mapped_uf)
  diag["municipality_uf_mismatch"]+=int(mismatch.sum())
  diag["municipality_unmapped"]+=int((~has_municipality & has_code).sum())
  diag["municipality_missing"]+=int((~has_code).sum())
  df.loc[df._uf.eq(""),"_uf"]=df.loc[df._uf.eq(""),"_mapped_uf"]
  df.loc[mismatch,"_municipality"]=""
  no_uf=df._uf.eq(""); diag["invalid_residence_uf"]+=int(no_uf.sum()); df=df.loc[~no_uf]
  valid+=len(df); state_only+=int(df._municipality.eq("").sum())
  add_groups(totals,df,"state","_uf"); add_groups(totals,df,"municipality","_municipality")
 return finish(disease,year,totals,{"disease":disease,"year":year,"format":"csv","source_url":url,"source_updated_at":updated,"rows_read":read,"valid_notifications":valid,"state_only_notifications":state_only,"municipality_mapped_notifications":valid-state_only,"diagnostics":dict(diag)})

def rows_other(path,fmt):
 if fmt=="parquet":
  try: import duckdb
  except ImportError as e: raise RuntimeError("Instale duckdb para Parquet: pip install duckdb") from e
  con=duckdb.connect()
  try:
   cols={r[0] for r in con.execute(f"DESCRIBE SELECT * FROM read_parquet('{path.as_posix()}')").fetchall()}
   if not FIELDS<=cols: raise RuntimeError("Parquet sem colunas obrigatórias.")
   names=sorted(FIELDS); cur=con.execute("SELECT "+",".join('"'+x+'"' for x in names)+f" FROM read_parquet('{path.as_posix()}')")
   while batch:=cur.fetchmany(30000):
    for values in batch: yield dict(zip(names,values))
  finally: con.close()
 elif fmt=="json":
  try: import ijson
  except ImportError as e: raise RuntimeError("Instale ijson para JSON: pip install ijson") from e
  prefix=None; candidate=None; candidate_keys=set()
  with path.open("rb") as f:
   for event_prefix,event,value in ijson.parse(f):
    if event=="start_map" and (event_prefix=="item" or event_prefix.endswith(".item")):
     candidate=event_prefix; candidate_keys=set()
    elif candidate and event=="map_key" and event_prefix.startswith(candidate+"."):
     key=event_prefix[len(candidate)+1:]
     if "." not in key: candidate_keys.add(key.upper())
    elif candidate and event=="end_map" and event_prefix==candidate:
     if FIELDS<=candidate_keys:
      prefix=candidate; break
     candidate=None; candidate_keys=set()
  if not prefix: raise RuntimeError("JSON não contém array de registros com os campos SINAN obrigatórios.")
  with path.open("rb") as f:
   yield from (item for item in ijson.items(f,prefix) if isinstance(item,dict))
 elif fmt=="xml":
  context=ET.iterparse(path,events=("start","end"))
  _,root=next(context)
  for event,element in context:
   if event!="end": continue
   row={child.tag.rsplit("}",1)[-1].upper():child.text or "" for child in list(element)}
   if FIELDS<=set(row):
    yield row
    element.clear()
    root.clear()
 else: raise RuntimeError("Formato não suportado: "+fmt)

def process_other(disease,year,path,fmt,url,updated,mapping):
 cfg=SOURCES[disease]; totals=defaultdict(empty); diag=defaultdict(int); read=valid=state_only=0
 for row in rows_other(path,fmt):
  read+=1
  if clean(row.get("TP_NOT"))!="2": diag["not_individual"]+=1; continue
  if agravo(row.get("ID_AGRAVO")) not in cfg["agravos"]: diag["wrong_disease_code"]+=1; continue
  if clean(row.get("NU_ANO"))!=str(year): diag["outside_file_year"]+=1; continue
  dt=notification_date(row.get("DT_NOTIFIC"))
  if not dt or dt.year!=year: diag["invalid_or_mismatched_notification_date"]+=1; continue
  if clean(row.get("NDUPLIC_N"))=="2": diag["duplicates"]+=1; continue
  c=clean(row.get("CLASSI_FIN")); criterion=clean(row.get("CRITERIO"))
  discarded=c in cfg["discarded"]; confirmed=c in cfg["confirmed"] and criterion in {"1","2"}
  if c in cfg["confirmed"] and not confirmed: diag["confirmed_classification_without_valid_criterion"]+=1
  if not criterion: diag["criterion_missing"]+=1
  elif criterion=="3": diag["criterion_under_investigation"]+=1
  elif criterion not in {"1","2"}: diag["criterion_unknown"]+=1
  uf=uf_code(row.get("SG_UF")); raw=clean(row.get("ID_MN_RESI")); mapped=mapping.get(raw)
  municipality=None
  if mapped and (not uf or mapped[1]==uf): municipality,uf=mapped
  elif mapped and uf and mapped[1]!=uf: diag["municipality_uf_mismatch"]+=1
  elif raw: diag["municipality_unmapped"]+=1
  else: diag["municipality_missing"]+=1
  if not uf: diag["invalid_residence_uf"]+=1; continue
  valid+=1; state_only+=municipality is None
  for level,code in (("state",uf),("municipality",municipality)):
   if code is None: continue
   b=totals[(level,code)]; b["notification_count"]+=1; b["probable_cases"]+=int(not discarded); b["confirmed_cases"]+=int(confirmed); b["discarded_cases"]+=int(discarded)
  if not c: diag["classification_missing_included_as_suspected"]+=1
  elif c not in cfg["discarded"]|cfg["confirmed"]: diag["other_or_inconclusive_included_as_suspected"]+=1
 return finish(disease,year,totals,{"disease":disease,"year":year,"format":fmt,"source_url":url,"source_updated_at":updated,"rows_read":read,"valid_notifications":valid,"state_only_notifications":state_only,"municipality_mapped_notifications":valid-state_only,"diagnostics":dict(diag)})

def process(disease,year,archive,url,updated,mapping,tmp):
 path=archive
 if zipfile.is_zipfile(path):
  with zipfile.ZipFile(path) as z:
   entries=[x for x in z.infolist() if not x.is_dir() and Path(x.filename).suffix.lower().lstrip(".") in FORMATS]
   if len(entries)!=1: raise RuntimeError("ZIP precisa conter exatamente um arquivo de dados.")
   info=entries[0]; path=tmp/Path(info.filename).name
   with z.open(info) as src,path.open("wb") as dst: shutil.copyfileobj(src,dst,1024*1024)
 fmt=path.suffix.lower().lstrip(".")
 return process_csv(disease,year,path,url,updated,mapping) if fmt=="csv" else process_other(disease,year,path,fmt,url,updated,mapping)

def timestamp(v):
 if not v: return None
 try:
  try:
   d=datetime.fromisoformat(str(v).replace("Z","+00:00"))
  except ValueError:
   from email.utils import parsedate_to_datetime
   d=parsedate_to_datetime(str(v))
  return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).astimezone(timezone.utc).isoformat()
 except (TypeError,ValueError,OverflowError): return None

def publish(disease,records,reports,resources):
 try: import psycopg
 except ImportError as e: raise RuntimeError("Instale psycopg: pip install 'psycopg[binary]'") from e
 from psycopg.types.json import Jsonb
 dsn=os.environ.get("ACOLHESUS_DATABASE_URL")
 if not dsn: raise RuntimeError("ACOLHESUS_DATABASE_URL não configurada.")
 ca=os.environ.get("ACOLHESUS_DB_CA_CERT"); cert=None
 if ca:
  if "BEGIN CERTIFICATE" in ca:
   fd,name=tempfile.mkstemp(suffix=".pem"); os.close(fd); cert=Path(name); cert.write_text(ca)
   ca=str(cert)
  dsn+=("&" if "?" in dsn else "?")+urllib.parse.urlencode({"sslrootcert":ca})
 cfg=SOURCES[disease]; key="sinan_"+disease
 resmeta=[{"year":y,"url":r.get("url"),"format":fmt,"updated_at":timestamp(r.get("last_modified") or r.get("metadata_modified"))} for y,(r,fmt) in sorted(resources.items())]
 updated=max((x["updated_at"] for x in resmeta if x["updated_at"]),default=None)
 metadata={"processor":"scripts/sinan-annual/import_annual.py","reference_years":list(YEARS),"aggregation":"annual_notification_year_by_residence","resources":resmeta,"privacy_min_group_size":5,"es_coverage_note":"A partir de 2020, ES utiliza e-SUS Vigilância em Saúde; SINAN pode não conter toda a cobertura estadual.","reports":reports}
 sources=[{"source_key":key,"dataset_key":disease,"publisher":"Ministério da Saúde","dataset_title":cfg["title"],"dataset_url":cfg["url"],"documentation_url":cfg["url"],"case_definition":"Casos prováveis: todas as notificações individuais não duplicadas, exceto classificações descartadas; confirmados somente quando CLASSI_FIN corresponde ao agravo e CRITERIO é 1 (laboratorial) ou 2 (clínico-epidemiológico).","is_active":True}]
 try:
  with psycopg.connect(dsn,connect_timeout=30) as con:
   with con.cursor() as cur:
    ibge,_=municipality_reference()
    municipalities=[]
    for item in ibge:
     code=str(item.get("id","")); micro=item.get("microrregiao") or {}; meso=micro.get("mesorregiao") or {}; state=meso.get("UF") or {}; state_code=str(state.get("id","")); region=(state.get("regiao") or {}).get("sigla","")
     if re.fullmatch(r"\d{7}",code) and state_code in UF and region in {"N","NE","CO","SE","S"}:
      municipalities.append({"ibge_code":code,"municipality_name":item.get("nome"),"state_uf":UF[state_code],"state_ibge_code":state_code,"region":region,"source_key":"ibge_localidades","source_reference":"https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome"})
    if not 5000<=len(municipalities)<=6000: raise RuntimeError("Resposta IBGE municipal incompleta.")
    cur.execute("select private.upsert_annual_reference_data(%s,%s)",(Jsonb(sources),Jsonb(municipalities)))
    reference_data=cur.fetchone()[0]
    digest=hashlib.sha256((disease+json.dumps(records,sort_keys=True,separators=(",",":"))).encode()).hexdigest()
    cur.execute("select private.begin_sync(%s,%s,%s,%s,%s,%s,%s)",(disease,key,digest,cfg["url"],updated,len(records),Jsonb(metadata)))
    run=cur.fetchone()[0]
    if run.get("status")=="published": return {"dataset":disease,"status":"published","idempotent_replay":True}
    sync=run["sync_id"]; batches=0
    if run.get("status")=="collecting":
     for offset in range(0,len(records),250):
      batches+=1
      rows=[{k:v for k,v in rec.items() if k in {"reference_year","reference_period","territory_level","territory_code","dimensions","measures"}} for rec in records[offset:offset+250]]
      cur.execute("select private.append_sync_batch(%s,%s,%s)",(sync,batches,Jsonb(rows)))
    cur.execute("select private.validate_sync(%s)",(sync,)); validation=cur.fetchone()[0]
    if validation.get("status")!="validated": raise RuntimeError("A validação do lote anual não foi aprovada.")
    cur.execute("select private.publish_sync(%s)",(sync,)); result=cur.fetchone()[0]
    if result.get("status")!="published": raise RuntimeError("A publicação anual não foi confirmada.")
    return {"dataset":disease,"status":"published","version_number":result.get("version_number"),"published_records":result.get("published_record_count"),"batches":batches,"reference_data":reference_data}
 finally:
  if cert: cert.unlink(missing_ok=True)

def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument("--only",choices=SOURCES); p.add_argument("--year",type=int,choices=YEARS)
 p.add_argument("--file",action="append",default=[],help="disease:year=/caminho/arquivo.zip (apenas dry-run)")
 p.add_argument("--publish",action="store_true"); p.add_argument("--skip-crosswalk",action="store_true")
 a=p.parse_args(); diseases=[a.only] if a.only else list(SOURCES); years=[a.year] if a.year else list(YEARS)
 overrides={}
 for item in a.file:
  key,path=item.split("=",1); d,y=key.split(":",1); y=int(y)
  if d not in SOURCES or y not in YEARS or not Path(path).is_file(): p.error("Arquivo manual inválido: "+item)
  overrides[(d,y)]=Path(path)
 if a.publish and (a.only or a.year or overrides or a.skip_crosswalk): p.error("--publish exige as 24 fontes oficiais e o cruzamento IBGE.")
 try:
  mapping,stats=({},{"crosswalk_skipped":True}) if a.skip_crosswalk else crosswalk()
  catalog=discover() if any((d,y) not in overrides for d in diseases for y in years) else {}
  reports=defaultdict(list); records=defaultdict(list)
  with tempfile.TemporaryDirectory(prefix="acolhesus-sinan-") as folder:
   tmp=Path(folder)
   for d in diseases:
    for y in years:
     if (d,y) in overrides: path=overrides[(d,y)]; r={"url":"local:"+path.name}; fmt=path.suffix.lower()
     else:
      r,fmt=catalog[d][y]; path=tmp/(d+str(y)+".zip"); download(r["url"],path)
     updated=timestamp(r.get("last_modified") or r.get("metadata_modified"))
     data,report=process(d,y,path,r["url"],updated,mapping,tmp)
     report["crosswalk"]=stats; reports[d].append(report); records[d].extend(data)
   result={"mode":"publish" if a.publish else "dry-run","supabase_writes_enabled":bool(a.publish),"period":"2019-2026","crosswalk":stats,"datasets":{}}
   for d in diseases:
    by_year=[]
    for y in years:
     state=[r for r in records[d] if r["reference_year"]==y and r["territory_level"]=="state"]
     by_year.append({"year":y,"uf_rows":len(state),"municipality_rows":sum(r["reference_year"]==y and r["territory_level"]=="municipality" for r in records[d]),"notifications":sum(r["measures"]["notification_count"] for r in state),"probable_cases":sum(r["measures"]["probable_cases"] for r in state),"confirmed_cases":sum(r["measures"]["confirmed_cases"] for r in state),"discarded_cases":sum(r["measures"]["discarded_cases"] for r in state)})
    result["datasets"][d]={"reports":reports[d],"annual_uf_totals":by_year,"aggregate_rows":len(records[d])}
   if a.publish:
    result["publications"]={d:publish(d,records[d],reports[d],catalog[d]) for d in diseases}
   print(json.dumps(result,ensure_ascii=False,indent=2))
  return 0
 except Exception as e:
  print(json.dumps({"status":"failed","supabase_writes_enabled":False,"error":str(e)},ensure_ascii=False,indent=2),file=sys.stderr); return 1

if __name__=="__main__": raise SystemExit(main())
