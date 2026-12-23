import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/views.css';
import './styles/gate.css';
import { startApp } from './app.js';
import { initPWA } from './pwa.js';

initPWA();

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startApp);
else startApp();
