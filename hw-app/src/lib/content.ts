export const LANGUAGES = ['en', 'ha', 'pcm'] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  ha: 'Hausa',
  pcm: 'Pidgin',
};

export interface LocalText {
  en: string;
  ha?: string;
  pcm?: string;
}

export interface ConsentSection {
  title: LocalText;
  body: LocalText;
}

export interface ConsentContent {
  languages: Language[];
  introduction: LocalText;
  sections: Record<'care' | 'kadchma' | 'planning' | 'research' | 'ai', ConsentSection>;
  withdrawal: LocalText;
}

export function textIn(text: LocalText | undefined, language: Language): string {
  return text ? text[language] || text.en : '';
}