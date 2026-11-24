import { describe, expect, it } from 'vitest';
import { resolveShareLinkRawUrl } from './browserDevPlatform';

describe('browserDevPlatform.resolveShareLinkRawUrl', () => {
  it('rewrites pobb.in links to /raw endpoints', () => {
    expect(resolveShareLinkRawUrl('https://pobb.in/AbCd1234')).toBe(
      'https://pobb.in/AbCd1234/raw',
    );
    expect(resolveShareLinkRawUrl('https://www.pobb.in/pob/XyZ987/')).toBe(
      'https://pobb.in/XyZ987/raw',
    );
    expect(resolveShareLinkRawUrl('https://pobb.in/AbCd1234/raw')).toBe(
      'https://pobb.in/AbCd1234/raw',
    );
  });

  it('rewrites pastebin.com links to /raw/<id>', () => {
    expect(resolveShareLinkRawUrl('https://pastebin.com/q1w2e3r4')).toBe(
      'https://pastebin.com/raw/q1w2e3r4',
    );
    expect(resolveShareLinkRawUrl('https://pastebin.com/raw/q1w2e3r4')).toBe(
      'https://pastebin.com/raw/q1w2e3r4',
    );
  });

  it('passes through generic https raw URLs and rejects unsafe protocols', () => {
    expect(resolveShareLinkRawUrl('https://example.com/builds/stormweaver.txt')).toBe(
      'https://example.com/builds/stormweaver.txt',
    );
    expect(() => resolveShareLinkRawUrl('javascript:alert(1)')).toThrow(
      /Unsupported share URL protocol/i,
    );
    expect(() => resolveShareLinkRawUrl('not a url')).toThrow(/Invalid share URL/i);
  });
});
