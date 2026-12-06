import type { ReactElement } from 'react';

/**
 * Placeholder root component for the Stage 1 monorepo scaffold.
 */
export function App(): ReactElement {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: '#0b0e14',
        color: '#f4f7fb',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        padding: '24px',
      }}
    >
      <section style={{ maxWidth: '540px', textAlign: 'center' }}>
        <h1 style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>Gesture Lines</h1>
        <p style={{ opacity: 0.8, lineHeight: 1.5 }}>
          Workspace scaffold ready. Webcam hand tracking and glowing ruler lines will be wired in
          subsequent stages.
        </p>
      </section>
    </main>
  );
}
