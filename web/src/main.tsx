import { createRoot } from 'react-dom/client';
import { Journal } from './journal/Journal';
import './style.css';

createRoot(document.getElementById('root')!).render(<Journal />);
