import { BarChart3, Database, HeartPulse, Home } from 'lucide-react';

export const navItems = [
  { to: '/', label: 'Visão geral', icon: Home, end: true },
  { to: '/analises', label: 'Infográfico', icon: BarChart3 },
  { to: '/fontes', label: 'Fontes e metodologia', icon: Database },
  { to: '/salvos', label: 'Consultas salvas', icon: HeartPulse },
];
