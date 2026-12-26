import type { Language } from '../shared/types.ts';

export const NAV_LABELS: Record<string, Record<Language, string>> = {
  overview: { en: 'Operations Overview', hi: 'संचालन सारांश' },
  intake: { en: 'Enquiries & Intake', hi: 'पूछताछ व बुकिंग' },
  schedule: { en: 'Scheduler & Queue', hi: 'शेड्यूल व कतार' },
  operator: { en: 'Operator Field App', hi: 'ऑपरेटर ऐप (PWA)' },
  tools: { en: 'Small Tools Desk', hi: 'छोटे उपकरण डेस्क' },
  maintenance: { en: 'Service & Spares', hi: 'मरम्मत व पार्ट्स' },
  billing: { en: 'Billing & Khata', hi: 'बिल व डिजिटल खाता' },
  farmers: { en: 'Farmers & Fields', hi: 'किसान व खेत' },
  analytics: { en: 'Owner Analytics', hi: 'मालिक डैशबोर्ड' },
  settings: { en: 'Settings & Audit', hi: 'सेटिंग्स व ऑडिट' },
  portal: { en: 'Farmer Link', hi: 'किसान पोर्टल' },
};

export const SHORT_NAV: Record<string, Record<Language, string>> = {
  overview: { en: 'Overview', hi: 'सारांश' },
  intake: { en: 'Intake', hi: 'पूछताछ' },
  schedule: { en: 'Schedule', hi: 'शेड्यूल' },
  operator: { en: 'Operator App', hi: 'ऑपरेटर' },
  tools: { en: 'Small Tools', hi: 'उपकरण' },
  maintenance: { en: 'Maintenance', hi: 'मरम्मत' },
  billing: { en: 'Billing & Khata', hi: 'बिल / खाता' },
  farmers: { en: 'Farmers', hi: 'किसान' },
  analytics: { en: 'Analytics', hi: 'रिपोर्ट' },
  settings: { en: 'Settings', hi: 'सेटिंग्स' },
  portal: { en: 'Check Farmer', hi: 'किसान डेटा' },
};

export function tr(lang: Language, en: string, hi: string): string {
  return lang === 'hi' ? hi : en;
}
