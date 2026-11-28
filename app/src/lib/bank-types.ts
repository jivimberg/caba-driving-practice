// Schema of app/public/data/bank.json, written only by scripts/verify.ts.

export type Origin = 'official' | 'reported' | 'manual';
export type SourceDoc = 'manual' | 'guia';

export interface BankSource {
  doc: SourceDoc;
  page: number;
  /** Set when the quote continues on the next page. */
  pageEnd: number | null;
  quote: string;
}

export interface BankQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  optionImages: (string | null)[] | null;
  image: string | null;
  origin: Origin;
  officialId: string | null;
  answerIndex: number;
  explanation: string;
  source: BankSource;
  trap: boolean;
  extraCheck: boolean;
}

export interface BankTopic {
  id: string;
  name: string;
}

export interface BankFile {
  producer: 'scripts/verify';
  schema: 1;
  version: string;
  fixture: boolean;
  topics: BankTopic[];
  questions: BankQuestion[];
}
