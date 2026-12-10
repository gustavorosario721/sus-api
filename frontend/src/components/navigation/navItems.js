import { Activity, BarChart3, Building2, Database, HeartPulse, Home, Map as MapIcon, Syringe, UserRound } from 'lucide-react';

export const navItems = [
  { to: '/', label: 'Visão geral', icon: Home, end: true },
  { to: '/mapa', label: 'Mapa interativo', icon: MapIcon },
  { to: '/rede', label: 'Rede de saúde', icon: Building2 },
  { to: '/epidemiologia', label: 'Epidemiologia', icon: Activity },
  { to: '/vacinacao', label: 'Vacinação', icon: Syringe },
  { to: '/analises', label: 'Infográfico', icon: BarChart3 },
  { to: '/fontes', label: 'Fontes e metodologia', icon: Database },
  { to: '/salvos', label: 'Consultas salvas', icon: HeartPulse },
  { to: '/perfil', label: 'Perfil profissional', icon: UserRound }
];
