import React from 'react';
import { FileSpreadsheet, FileText, Moon, Sun, Github } from 'lucide-react';
import { themeStore } from '../theme/themeStore';
import { useTheme } from '../theme/useTheme';
import './Home.css';

interface HomeProps {
  onNavigate: (path: string) => void;
}

export function Home({ onNavigate }: HomeProps) {
  const { resolvedTheme } = useTheme();

  const toggleTheme = () => {
    themeStore.toggleTheme();
  };

  return (
    <div className="home">
      <header className="home-header">
        <div className="home-logo">
          <span className="logo-euro">Euro</span>
          <span className="logo-suite">Suite</span>
        </div>
        <div className="home-header-actions">
          <a
            href="https://github.com"
            target="_blank"
            rel="noopener noreferrer"
            className="home-header-btn"
            title="View on GitHub"
          >
            <Github size={20} />
          </a>
          <button
            className="home-header-btn"
            onClick={toggleTheme}
            title={`Switch to ${resolvedTheme === 'light' ? 'dark' : 'light'} mode`}
          >
            {resolvedTheme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
          </button>
        </div>
      </header>

      <main className="home-main">
        <div className="home-hero">
          <h1>Cloud-Independent Productivity</h1>
          <p>
            Your data, your control. Create spreadsheets and documents that live on your device,
            with optional cloud sync on your own terms.
          </p>
        </div>

        <div className="home-apps">
          <button
            className="app-card app-card-cells"
            onClick={() => onNavigate('/cells')}
          >
            <div className="app-card-icon">
              <FileSpreadsheet size={48} />
            </div>
            <div className="app-card-content">
              <h2>Cells</h2>
              <p>Spreadsheets with formulas, charts, and full Excel compatibility</p>
            </div>
            <div className="app-card-badge">Sheets</div>
          </button>

          <button
            className="app-card app-card-docs"
            onClick={() => onNavigate('/docs')}
          >
            <div className="app-card-icon">
              <FileText size={48} />
            </div>
            <div className="app-card-content">
              <h2>Letters</h2>
              <p>Markdown-native documents with rich formatting and export options</p>
            </div>
            <div className="app-card-badge">Docs</div>
          </button>
        </div>

        <div className="home-features">
          <div className="feature">
            <div className="feature-icon">🔒</div>
            <h3>Privacy First</h3>
            <p>Your data stays on your device. No tracking, no cloud lock-in.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">⚡</div>
            <h3>Lightning Fast</h3>
            <p>Built with modern web tech for instant response times.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">📱</div>
            <h3>Works Anywhere</h3>
            <p>Desktop, tablet, or phone. No installation required.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">🌍</div>
            <h3>Open Source</h3>
            <p>Fully open source. Audit, fork, or contribute.</p>
          </div>
        </div>
      </main>

      <footer className="home-footer">
        <p>
          Built with{' '}
          <span role="img" aria-label="love">
            ❤️
          </span>{' '}
          for the open web
        </p>
      </footer>
    </div>
  );
}
