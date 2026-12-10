import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';

function DestinationLink({ item, onClick }) {
  const Icon = item.icon;
  return <NavLink
    to={item.to}
    end={item.end}
    onClick={onClick}
    className={({ isActive }) => `nav-link-item ${isActive ? 'active' : ''}`}
  >
    <Icon size={16} strokeWidth={1.85} aria-hidden="true" />
    <span>{item.label}</span>
    {item.to === '/mapa' && <span className="nav-dot" aria-hidden="true" />}
  </NavLink>;
}

export function PrimaryNavigation({ items, mobileOpen, onMobileClose }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);
  const moreButtonRef = useRef(null);
  const location = useLocation();
  const primaryItems = items.slice(0, 5);
  const secondaryItems = items.slice(5);
  const activeSecondary = secondaryItems.find(item => item.to === location.pathname);

  useEffect(() => setMoreOpen(false), [location.pathname]);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onPointerDown = event => {
      if (!moreRef.current?.contains(event.target)) setMoreOpen(false);
    };
    const onKeyDown = event => {
      if (event.key !== 'Escape') return;
      setMoreOpen(false);
      moreButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const closeNavigation = () => {
    setMoreOpen(false);
    onMobileClose?.();
  };

  return <nav id="primary-navigation" className={`main-nav ${mobileOpen ? 'main-nav-open' : ''}`} aria-label="Navegação principal">
    <div className="nav-desktop-wide">
      {items.map(item => <DestinationLink key={item.to} item={item} onClick={closeNavigation} />)}
    </div>
    <div className="nav-desktop-compact">
      {primaryItems.map(item => <DestinationLink key={item.to} item={item} onClick={closeNavigation} />)}
      <div
        className="nav-more-wrap"
        ref={moreRef}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
        }}
      >
        <button
          ref={moreButtonRef}
          className={`nav-link-item nav-more-trigger ${activeSecondary ? 'active' : ''}`}
          type="button"
          aria-expanded={moreOpen}
          aria-controls="nav-more-panel"
          aria-label={activeSecondary ? `Mais destinos. Página atual: ${activeSecondary.label}` : 'Mais destinos'}
          onClick={() => setMoreOpen(value => !value)}
        >
          <span>Mais</span>
          {activeSecondary && <span className="nav-more-current-dot" aria-hidden="true" />}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <div className="nav-more-panel" id="nav-more-panel" hidden={!moreOpen} role="group" aria-label="Outros destinos">
          {secondaryItems.map(item => <DestinationLink key={item.to} item={item} onClick={closeNavigation} />)}
        </div>
      </div>
    </div>
    <div className="nav-mobile-links">
      {items.map(item => <DestinationLink key={item.to} item={item} onClick={closeNavigation} />)}
    </div>
  </nav>;
}
