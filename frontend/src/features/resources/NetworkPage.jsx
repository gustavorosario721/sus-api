import { PageHeading } from '../../components/ui.jsx';
import { RESOURCE_SECTIONS } from './queryFields.jsx';
import { ResourceExplorer } from './ResourceExplorer.jsx';

export default function NetworkPage() {
  return <>
    <PageHeading eyebrow="ESTRUTURA ASSISTENCIAL" title="Rede de saúde" description="Pesquise UBS, hospitais, estabelecimentos e informações cadastrais do CNES." />
    <ResourceExplorer initialResource="ubs" allowedResources={RESOURCE_SECTIONS.network} title="Estabelecimentos e serviços" />
  </>;
}
