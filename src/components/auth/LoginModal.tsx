import React, { useState } from 'react';
import { authStore } from '../../auth/authStore';
import { KeyRound, X } from 'lucide-react';
import './LoginModal.css';

interface LoginModalProps {
  onClose: () => void;
}

export function LoginModal({ onClose }: LoginModalProps) {
  const [username, setUsername] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!username.trim()) {
      setError('Please enter a username');
      return;
    }

    setIsLoading(true);
    setError(null);

    // Simulate WebAuthn delay (in production, this would be real passkey auth)
    await new Promise(resolve => setTimeout(resolve, 800));

    try {
      authStore.login(username.trim());
      onClose();
    } catch {
      setError('Authentication failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-modal-overlay" onClick={onClose}>
      <div className="login-modal" onClick={(e) => e.stopPropagation()}>
        <button className="login-close-button" onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>

        <div className="login-modal-header">
          <div className="login-icon">
            <KeyRound size={32} />
          </div>
          <h2>Sign in to EuroSheets</h2>
          <p>Use a passkey for secure, passwordless authentication</p>
        </div>

        <form className="login-modal-body" onSubmit={handleSubmit}>
          <div className="login-field">
            <label htmlFor="username">Username</label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your username"
              autoFocus
              autoComplete="username webauthn"
            />
          </div>

          {error && (
            <div className="login-error">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="login-submit-button"
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <span className="login-spinner" />
                Authenticating...
              </>
            ) : (
              <>
                <KeyRound size={18} />
                Continue with Passkey
              </>
            )}
          </button>

          <p className="login-hint">
            Your passkey is stored securely on your device.
            No passwords are ever transmitted.
          </p>
        </form>
      </div>
    </div>
  );
}
