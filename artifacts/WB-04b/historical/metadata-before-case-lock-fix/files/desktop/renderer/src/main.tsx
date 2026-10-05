import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppErrorBoundary } from './ErrorNotice';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Renderer root is missing');

// The boundary renders a fixed error; never log raw render exceptions or component props.
createRoot(root, { onCaughtError: () => undefined }).render(
  <StrictMode>
    <AppErrorBoundary><App /></AppErrorBoundary>
  </StrictMode>,
);
