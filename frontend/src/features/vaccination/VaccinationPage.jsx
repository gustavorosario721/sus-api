import { useCallback, useState } from 'react';
import { PageHeading } from '../../components/ui.jsx';
import { RESOURCE_SECTIONS } from '../resources/queryFields.jsx';
import { ResourceExplorer } from '../resources/ResourceExplorer.jsx';
import VaccinationOverview from './VaccinationOverview.jsx';

export default function VaccinationPage({ user, onOpenAuth }) {
  const [result, setResult] = useState(null);
  const onResultChange = useCallback((payload, filters, resource) => {
    setResult(payload ? { payload, filters, resource } : null);
  }, []);

  return <>
    <PageHeading eyebrow="IMUNIZAÇÃO · PROGRAMA NACIONAL DE IMUNIZAÇÕES" title="Vacinação" description="Consulte bases oficiais, acompanhe a referência publicada e compare somente os indicadores que a resposta fornece." />
    <VaccinationOverview result={result} />
    <ResourceExplorer initialResource="vaccination2026" allowedResources={RESOURCE_SECTIONS.vaccination} user={user} onOpenAuth={onOpenAuth} onResultChange={onResultChange} title="Consulta de vacinação" />
  </>;
}
