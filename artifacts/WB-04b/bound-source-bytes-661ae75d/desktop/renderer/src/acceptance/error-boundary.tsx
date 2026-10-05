// Separate acceptance entry. No debug controls are imported by the product entry.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppErrorBoundary } from '../ErrorNotice';
import '../styles.css';

function SyntheticFailure(): never { throw new Error('SYNTHETIC_PRIVATE_PATH'); }
function Fixture(): React.JSX.Element {
  const [fail, setFail] = useState(false);
  return fail ? <SyntheticFailure /> : <button data-action="crash" onClick={() => setFail(true)}>Boundary fixture ready</button>;
}
createRoot(document.getElementById('root')!, { onCaughtError: () => undefined }).render(<AppErrorBoundary><Fixture /></AppErrorBoundary>);
