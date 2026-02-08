import React from 'react';

// Version is injected at build time via src/version.ts
import { APP_VERSION } from '../version';
const VERSION = APP_VERSION;

const styles = {
  statusBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: '16px',
    padding: '4px 12px',
    background: '#f8f9fa',
    borderTop: '1px solid #e0e0e0',
    fontSize: '11px',
    color: '#5f6368',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    flexShrink: 0,
  } as React.CSSProperties,
  item: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  } as React.CSSProperties,
  separator: {
    color: '#dadce0',
  } as React.CSSProperties,
};

export function StatusBar() {
  const locale = navigator.language || 'en-US';
  const region = new Intl.DisplayNames([locale], { type: 'region' });
  const regionCode = locale.split('-')[1] || 'US';
  const regionName = region.of(regionCode) || regionCode;

  return (
    <div style={styles.statusBar}>
      <span style={styles.item}>{regionName}</span>
      <span style={styles.separator}>|</span>
      <span style={styles.item}>v{VERSION}</span>
      <span style={styles.separator}>|</span>
      <span style={styles.item}>Cells</span>
    </div>
  );
}
