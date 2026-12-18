import { Database, Home, Info } from 'lucide-react';

export const navItems = [
  { to: '/', label: 'Início', icon: Home, end: true },
  { to: '/fontes', label: 'Fontes e metodologia', icon: Database },
  { to: '/sobre', label: 'Sobre o AcolheSUS', icon: Info },
];
