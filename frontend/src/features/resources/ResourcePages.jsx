import { MapPinned } from 'lucide-react';
import { PageHeading } from '../../components/ui.jsx';
import { RESOURCE_SECTIONS } from './queryFields.jsx';
import { ResourceExplorer } from './ResourceExplorer.jsx';
import VaccinationPage from '../vaccination/VaccinationPage.jsx';
export { VaccinationPage };
export function MapPage({ user, onOpenAuth }) {
  return <div className="immersive-map-page"><PageHeading eyebrow="EXPLORAÇÃO GEOGRÁFICA" title="Mapa de inteligência em saúde" description="Uma visão territorial interativa da rede pública. Explore a distribuição dos estabelecimentos a partir das coordenadas publicadas nas bases oficiais." right={<span className="map-title-chip"><MapPinned size={15} /> MapLibre · OpenFreeMap</span>} /><ResourceExplorer initialResource="cnesEstablishments" allowedResources={RESOURCE_SECTIONS.map} user={user} onOpenAuth={onOpenAuth} withMap immersiveMap title="Exploração territorial" /></div>;
}
export function NetworkPage({ user, onOpenAuth }) {
  return <><PageHeading eyebrow="ESTRUTURA ASSISTENCIAL" title="Rede de saúde" description="Pesquise UBS, hospitais, estabelecimentos e informações cadastrais do CNES." /><ResourceExplorer initialResource="ubs" allowedResources={RESOURCE_SECTIONS.network} user={user} onOpenAuth={onOpenAuth} title="Estabelecimentos e serviços" /></>;
}
export function EpidemiologyPage({ user, onOpenAuth }) {
  return <><PageHeading eyebrow="VIGILÂNCIA EM SAÚDE" title="Epidemiologia" description="Explore os registros de notificação de Dengue, Zika e chikungunya publicados pelo DEMAS. O recorte territorial da Dengue corresponde ao município da unidade notificadora; o endpoint não oferece filtro anual." /><ResourceExplorer initialResource="febreMaculosa" allowedResources={RESOURCE_SECTIONS.epidemiology} user={user} onOpenAuth={onOpenAuth} withMap title="Indicadores epidemiológicos" /></>;
}
