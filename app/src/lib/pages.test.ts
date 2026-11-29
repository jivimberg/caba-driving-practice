import { describe, expect, it } from 'vitest';
import { pageLabel } from './pages';

describe('pageLabel', () => {
  it('shows the printed page number', () => {
    expect(pageLabel({ page: 87, pageEnd: null, printedPage: '86', printedPageEnd: null })).toBe('pág. 86');
    expect(pageLabel({ page: 14, pageEnd: null, printedPage: 'XIV', printedPageEnd: null })).toBe('pág. XIV');
  });
  it('shows printed ranges', () => {
    expect(pageLabel({ page: 87, pageEnd: 88, printedPage: '86', printedPageEnd: '87' })).toBe('págs. 86-87');
  });
  it('falls back to the PDF page, and says so, when a page has no printed number', () => {
    expect(pageLabel({ page: 13, pageEnd: null, printedPage: null, printedPageEnd: null })).toBe('pág. 13 del PDF');
    expect(pageLabel({ page: 13, pageEnd: 14, printedPage: null, printedPageEnd: 'XIV' })).toBe('págs. 13-14 del PDF');
    expect(pageLabel({ page: 5, pageEnd: null })).toBe('pág. 5 del PDF');
  });
});
