import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

/**
 * Placeholder for a screen not yet built.
 * Screen workers: replace the page that renders this with the full screen
 * ported from FYP-polished-v18.html, then delete this component's usage.
 */
export default function PlaceholderPage({ title, view }: { title: string; view: string }) {
  const { demoMode } = useAuth();
  return (
    <div className="view active" id={`view-${view}`}>
      <div className="panel" style={{ margin: 24 }}>
        <h1>{title}</h1>
        <p className="hint" style={{ marginTop: 8 }}>
          TODO: implemented by screen worker — the full {title} screen from
          FYP-polished-v18.html (view-{view}) goes here.
        </p>
        {demoMode && (
          <p className="hint" style={{ marginTop: 8 }}>
            Demo mode: the backend is unreachable, so this screen will show demo data.
          </p>
        )}
        <p style={{ marginTop: 16 }}>
          <Link to="/dashboard">← Back to Dashboard</Link>
        </p>
      </div>
    </div>
  );
}
