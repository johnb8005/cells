import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, Moon, Sun, Github, Shield, Zap, Globe, Code, ArrowRight, Sparkles } from 'lucide-react';
import { themeStore } from '../theme/themeStore';
import { useTheme } from '../theme/useTheme';
import './Home.css';

interface HomeProps {
  onNavigate: (path: string) => void;
}

export function Home({ onNavigate }: HomeProps) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const toggleTheme = () => {
    themeStore.toggleTheme();
  };

  return (
    <div className="home">
      {/* Animated background */}
      <div className="home-bg">
        <div className="home-bg-gradient" />
        <div className="home-bg-grid" />
      </div>

      {/* Header */}
      <header className="home-header">
        <div className="home-logo">
          <div className="logo-icon">
            <Sparkles size={20} />
          </div>
          <span>Desk</span>
        </div>
        <nav className="home-nav">
          <a href="#apps" className="home-nav-link">Apps</a>
          <a href="#features" className="home-nav-link">Features</a>
          <a href="https://github.com" target="_blank" rel="noopener noreferrer" className="home-nav-link">
            <Github size={18} />
          </a>
          <button className="home-theme-btn" onClick={toggleTheme} title="Toggle theme">
            {resolvedTheme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </nav>
      </header>

      {/* Hero */}
      <section className={`home-hero ${mounted ? 'mounted' : ''}`}>
        <div className="hero-badge">
          <span className="hero-badge-dot" />
          Open Source & Privacy-First
        </div>
        <h1>
          Your productivity.<br />
          <span className="hero-gradient">Your rules.</span>
        </h1>
        <p className="hero-subtitle">
          Powerful spreadsheets and documents that live on your device.
          No cloud lock-in. No subscriptions. Just work.
        </p>
        <div className="hero-cta">
          <button className="btn-primary" onClick={() => onNavigate('/cells')}>
            Get Started
            <ArrowRight size={18} />
          </button>
          <a href="https://github.com" target="_blank" rel="noopener noreferrer" className="btn-secondary">
            <Github size={18} />
            Star on GitHub
          </a>
        </div>
      </section>

      {/* Apps */}
      <section id="apps" className={`home-apps ${mounted ? 'mounted' : ''}`}>
        <div className="section-header">
          <h2>Choose your tool</h2>
          <p>Two powerful apps, one seamless experience</p>
        </div>

        <div className="apps-grid">
          <button className="app-card app-card-cells" onClick={() => onNavigate('/cells')}>
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <FileSpreadsheet size={28} />
                </div>
                <span className="app-card-badge">Spreadsheets</span>
              </div>
              <h3>Cells</h3>
              <p>Full-featured spreadsheets with 400+ formulas, charts, and Excel import/export.</p>
              <ul className="app-card-features">
                <li>Excel & CSV compatible</li>
                <li>Real-time formulas</li>
                <li>Charts & visualizations</li>
              </ul>
              <div className="app-card-action">
                Open Cells
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button className="app-card app-card-letters" onClick={() => onNavigate('/docs')}>
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <FileText size={28} />
                </div>
                <span className="app-card-badge">Documents</span>
              </div>
              <h3>Letters</h3>
              <p>Beautiful markdown editor with live preview, DOCX export, and distraction-free writing.</p>
              <ul className="app-card-features">
                <li>Markdown native</li>
                <li>Word import/export</li>
                <li>Focus mode</li>
              </ul>
              <div className="app-card-action">
                Open Letters
                <ArrowRight size={16} />
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Features */}
      <section id="features" className={`home-features ${mounted ? 'mounted' : ''}`}>
        <div className="section-header">
          <h2>Why Desk?</h2>
          <p>Built for people who value ownership</p>
        </div>

        <div className="features-grid">
          <div className="feature-card">
            <div className="feature-icon">
              <Shield size={24} />
            </div>
            <h3>Privacy by Design</h3>
            <p>Your data never leaves your device unless you want it to. No telemetry, no tracking.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon">
              <Zap size={24} />
            </div>
            <h3>Instant Performance</h3>
            <p>WebAssembly-powered engine for spreadsheet calculations at native speed.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon">
              <Globe size={24} />
            </div>
            <h3>Works Offline</h3>
            <p>Full functionality without internet. Sync when you're ready, on your terms.</p>
          </div>

          <div className="feature-card">
            <div className="feature-icon">
              <Code size={24} />
            </div>
            <h3>Open Source</h3>
            <p>MIT licensed. Audit the code, self-host, or contribute to the project.</p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="home-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="home-logo">
              <div className="logo-icon">
                <Sparkles size={16} />
              </div>
              <span>Desk</span>
            </div>
            <p>Productivity without compromise.</p>
          </div>
          <div className="footer-links">
            <a href="https://github.com" target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href="#apps">Apps</a>
            <a href="#features">Features</a>
          </div>
        </div>
        <div className="footer-bottom">
          <p>Built for the open web. No cookies, no tracking.</p>
        </div>
      </footer>
    </div>
  );
}
