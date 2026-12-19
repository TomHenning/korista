// @vitest-environment node

import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const headersContent = readFileSync(new URL('../public/_headers', import.meta.url), 'utf-8');
const redirectsContent = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf-8');
const htmlContent = readFileSync(new URL('../index.html', import.meta.url), 'utf-8');

function parseHeaders(content: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let currentPath = '';
  let currentHeaders = new Map<string, string>();

  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#') || trimmed === '') {
      continue;
    }
    if (!line.startsWith(' ')) {
      if (currentPath && currentHeaders.size > 0) {
        rules.set(currentPath, currentHeaders);
      }
      currentPath = trimmed;
      currentHeaders = new Map<string, string>();
    } else {
      const colonIndex = trimmed.indexOf(':');
      if (colonIndex > 0) {
        const name = trimmed.slice(0, colonIndex).trim().toLowerCase();
        const value = trimmed.slice(colonIndex + 1).trim();
        currentHeaders.set(name, value);
      }
    }
  }
  if (currentPath && currentHeaders.size > 0) {
    rules.set(currentPath, currentHeaders);
  }
  return rules;
}

describe('Security headers', () => {
  const rules = parseHeaders(headersContent);

  it('has all required headers on /* rule', () => {
    const rootRule = rules.get('/*');
    expect(rootRule).toBeDefined();
    expect(rootRule!.has('content-security-policy')).toBe(true);
    expect(rootRule!.has('x-content-type-options')).toBe(true);
    expect(rootRule!.get('x-content-type-options')).toBe('nosniff');
    expect(rootRule!.has('referrer-policy')).toBe(true);
    expect(rootRule!.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(rootRule!.has('permissions-policy')).toBe(true);
    expect(rootRule!.has('strict-transport-security')).toBe(true);
    expect(rootRule!.has('x-frame-options')).toBe(true);
  });

  it('CSP has no unsafe-eval and no unsafe-inline in script-src', () => {
    const csp = rules.get('/*')!.get('content-security-policy')!;
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
  });

  it('CSP has frame-ancestors none, base-uri self, form-action self', () => {
    const csp = rules.get('/*')!.get('content-security-policy')!;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  it("CSP connects only to the installation's own Supabase and Worker, filled in by deploy.sh", () => {
    const csp = rules.get('/*')!.get('content-security-policy')!;
    expect(csp).toContain("connect-src 'self' https://SUPABASE_HOST wss://SUPABASE_HOST https://FILES_WORKER_ORIGIN;");
    // Profile pictures come from the Worker
    expect(csp).toContain("img-src 'self' data: blob: https://FILES_WORKER_ORIGIN;");
    expect(csp).not.toContain('*');
  });

  it('has /assets/* rule with immutable Cache-Control', () => {
    const assetsRule = rules.get('/assets/*');
    expect(assetsRule).toBeDefined();
    expect(assetsRule!.get('cache-control')).toContain('immutable');
  });

  it('has /sw.js rule with no-cache Cache-Control', () => {
    const swRule = rules.get('/sw.js');
    expect(swRule).toBeDefined();
    expect(swRule!.get('cache-control')).toBe('no-cache');
  });
});

describe('Redirects', () => {
  it('has SPA fallback redirect', () => {
    const lines = redirectsContent.trim().split('\n');
    expect(lines.length).toBe(1);
    const parts = lines[0].split(/\s+/);
    expect(parts).toEqual(['/*', '/index.html', '200']);
  });
});

describe('index.html', () => {
  it('has no inline scripts', () => {
    const scriptTags = htmlContent.match(/<script[^>]*>/gi) || [];
    for (const tag of scriptTags) {
      expect(tag).toMatch(/src=/);
    }
  });
});
