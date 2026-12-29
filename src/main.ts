import './ui/style.css';
import { App } from './ui/app.ts';
import { setupPwa } from './ui/pwa.ts';

new App(document.getElementById('app')!);
setupPwa();
