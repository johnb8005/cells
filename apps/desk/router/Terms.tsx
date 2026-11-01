import React from "react";
import { ArrowLeft, Moon, Sun, Sparkles } from "lucide-react";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import "./Terms.css";

interface TermsProps {
  onNavigate: (path: string) => void;
}

export function Terms({ onNavigate }: TermsProps) {
  const { resolvedTheme } = useTheme();

  const toggleTheme = () => {
    themeStore.toggleTheme();
  };

  return (
    <div className="terms-page">
      <header className="terms-header">
        <button className="terms-back" onClick={() => onNavigate("/")}>
          <ArrowLeft size={18} />
          <span>Back</span>
        </button>
        <div
          className="home-logo"
          onClick={() => onNavigate("/")}
          style={{ cursor: "pointer" }}
        >
          <div className="logo-icon">
            <Sparkles size={20} />
          </div>
          <span>Desk</span>
        </div>
        <button
          className="home-theme-btn"
          onClick={toggleTheme}
          title="Toggle theme"
        >
          {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </header>

      <main className="terms-content">
        <h1>Terms of Service</h1>
        <p className="terms-updated">Last updated: February 2026</p>

        <section>
          <h2>1. Acceptance of Terms</h2>
          <p>
            By accessing and using Desk ("the Service"), you accept and agree to
            be bound by these Terms of Service. If you do not agree to these
            terms, please do not use the Service.
          </p>
        </section>

        <section>
          <h2>2. Description of Service</h2>
          <p>
            Desk is a privacy-first productivity suite that includes Cells
            (spreadsheets) and Letters (documents). The Service operates
            primarily on your local device, with optional cloud synchronization
            features.
          </p>
        </section>

        <section>
          <h2>3. Privacy & Data</h2>
          <p>
            Your privacy is fundamental to our design. By default, all your data
            stays on your device. We do not collect, store, or process your
            documents or spreadsheets on our servers unless you explicitly
            enable cloud sync features.
          </p>
          <ul>
            <li>No telemetry or usage tracking</li>
            <li>No cookies for advertising purposes</li>
            <li>No selling of user data</li>
            <li>Local-first architecture</li>
          </ul>
        </section>

        <section>
          <h2>4. User Responsibilities</h2>
          <p>You are responsible for:</p>
          <ul>
            <li>Maintaining backups of your local data</li>
            <li>Keeping your device and browser secure</li>
            <li>Any content you create using the Service</li>
            <li>Compliance with applicable laws in your jurisdiction</li>
          </ul>
        </section>

        <section>
          <h2>5. Intellectual Property</h2>
          <p>
            You retain full ownership of all content you create using the
            Service. We claim no rights to your documents, spreadsheets, or any
            other user-generated content.
          </p>
        </section>

        <section>
          <h2>6. Disclaimer of Warranties</h2>
          <p>
            The Service is provided "as is" without warranties of any kind,
            either express or implied. We do not guarantee that the Service will
            be uninterrupted, secure, or error-free.
          </p>
        </section>

        <section>
          <h2>7. Limitation of Liability</h2>
          <p>
            To the maximum extent permitted by law, we shall not be liable for
            any indirect, incidental, special, consequential, or punitive
            damages resulting from your use of or inability to use the Service.
          </p>
        </section>

        <section>
          <h2>8. Changes to Terms</h2>
          <p>
            We reserve the right to modify these terms at any time. We will
            notify users of any material changes by updating the "Last updated"
            date. Continued use of the Service after changes constitutes
            acceptance of the new terms.
          </p>
        </section>

        <section>
          <h2>9. Contact</h2>
          <p>
            For questions about these Terms of Service, please open an issue on
            our GitHub repository or contact us through the appropriate
            channels.
          </p>
        </section>
      </main>

      <footer className="terms-footer">
        <p>Desk - Productivity without compromise.</p>
      </footer>
    </div>
  );
}
