import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import './design-system.css';
import './liquid-glass.css';
import './experience-overhaul.css';
import './readability-tuning.css';
import App from './App.jsx';
import RenderErrorBoundary from './components/RenderErrorBoundary.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <RenderErrorBoundary>
        <App />
      </RenderErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>
);
