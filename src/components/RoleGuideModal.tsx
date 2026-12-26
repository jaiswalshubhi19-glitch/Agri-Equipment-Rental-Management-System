import { useEffect } from 'react';
import {
  X,
  Briefcase,
  ClipboardList,
  Smartphone,
  Wrench,
  Package,
  UserCheck,
  ArrowRight,
} from 'lucide-react';
import type { Language, UserRole } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

interface RoleInfo {
  role: UserRole;
  icon: typeof Briefcase;
  titleEn: string;
  titleHi: string;
  mainEn: string;
  mainHi: string;
  featuresEn: string[];
  featuresHi: string[];
}

const ROLE_GUIDE: RoleInfo[] = [
  {
    role: 'owner',
    icon: Briefcase,
    titleEn: 'Owner',
    titleHi: 'मालिक',
    mainEn: 'Oversees business finances, machine profitability, and overall pricing rules.',
    mainHi: 'व्यापार की कमाई, मशीन लाभ, बकाया खाता और किराया नियम देखता है।',
    featuresEn: [
      'Total billed (0% GST), outstanding khata, 40% subsidy & loan EMIs',
      'Income vs. running cost per machine & diesel anomaly alerts',
      'Invoices, UPI QR collections, reminders & operator pay',
      'Update rental rates, inspect override audit logs & customize themes',
    ],
    featuresHi: [
      'कुल बिल (0% GST), बकाया खाता, 40% सब्सिडी और लोन EMI',
      'हर मशीन का लाभ-खर्च और डीज़ल खपत अलर्ट',
      'बिल, UPI QR भुगतान, रिमाइंडर और ऑपरेटर वेतन',
      'किराया दरें, ऑडिट लॉग और ऐप थीम सेटिंग्स',
    ],
  },
  {
    role: 'manager',
    icon: ClipboardList,
    titleEn: 'Manager',
    titleHi: 'मैनेजर',
    mainEn: 'Runs daily farmer enquiries, conflict-free machine scheduling, and fair queues.',
    mainHi: 'दैनिक पूछताछ, बिना टकराव के मशीन शेड्यूल और कतार संभालता है।',
    featuresEn: [
      'Convert calls, WhatsApp/voice notes & sarpanch group requests',
      'Assign machines & operators with automatic travel buffers',
      'Fair FIFO queue order, rain delay shifts & audited overrides',
      'Manage farmers, bigha-to-acre field records & small tools desk',
    ],
    featuresHi: [
      'कॉल, वॉयस नोट और सरपंच समूह बुकिंग दर्ज करें',
      'मशीन और ऑपरेटर को बिना टकराव स्लॉट आवंटित करें',
      'FIFO कतार, वर्षा देरी शिफ्ट और ऑडिटेड ओवरराइड',
      'किसान व खेत (बीघा→एकड़) और छोटे उपकरण डेस्क',
    ],
  },
  {
    role: 'operator',
    icon: Smartphone,
    titleEn: 'Operator',
    titleHi: 'ऑपरेटर',
    mainEn: 'Records fieldwork directly from the farm on mobile, including offline mode.',
    mainHi: 'खेत से सीधे मोबाइल पर कार्य, मीटर रीडिंग और डीज़ल दर्ज करता है।',
    featuresEn: [
      'Choose any operator profile with one tap (no password needed by default)',
      'Log start/end engine hour meters & non-billable stuck time',
      'Enter farmer-confirmed acres, attach field photo & tap/OTP sign-off',
      'Log diesel refills & report mid-field breakdowns immediately',
    ],
    featuresHi: [
      'लॉग इन के बाद कोई भी ऑपरेटर प्रोफ़ाइल चुनें',
      'शुरू/अंत मीटर रीडिंग और फँसने का समय दर्ज करें',
      'पुष्ट एकड़, खेत की फोटो और किसान टच/OTP सहमति',
      'डीज़ल भराव और मशीन खराबी की तुरंत रिपोर्ट',
    ],
  },
  {
    role: 'mechanic',
    icon: Wrench,
    titleEn: 'Mechanic',
    titleHi: 'मैकेनिक',
    mainEn: 'Handles machine breakdowns, scheduled engine-hour service, and spare parts.',
    mainHi: 'मशीन खराबी की मरम्मत, समय पर सर्विस और स्पेयर पार्ट्स देखता है।',
    featuresEn: [
      'Track open breakdown tickets & mark repairs resolved',
      'Engine-hour service alerts & completed service history',
      'Spare parts inventory with low-stock warnings',
      'Keep affected waiting farmers updated during downtime',
    ],
    featuresHi: [
      'सक्रिय खराबी टिकट देखें और मरम्मत पूरी करें',
      'इंजन घंटे के अनुसार सर्विस अलर्ट और इतिहास',
      'स्पेयर पार्ट्स स्टॉक और कम स्टॉक चेतावनी',
      'मशीन बंद होने पर प्रतीक्षित किसानों की जानकारी',
    ],
  },
  {
    role: 'storekeeper',
    icon: Package,
    titleEn: 'Store',
    titleHi: 'स्टोर',
    mainEn: 'Manages small tool rentals (sprayers, water pumps), deposits, and late returns.',
    mainHi: 'छोटे उपकरण (स्प्रेयर, पंप), जमा राशि और देर से वापसी संभालता है।',
    featuresEn: [
      'Check out tools with ₹1,000 deposit & condition notes',
      'Auto-calculate late fees, damage deductions & refunds on return',
      'Track overdue returns & send farmer reminders',
      'Manage the peak-season tool waitlist',
    ],
    featuresHi: [
      '₹1,000 जमा और स्थिति नोट के साथ उपकरण जारी करें',
      'वापसी पर विलंब शुल्क, नुकसान कटौती और रिफंड गणना',
      'विलंबित वापसी ट्रैक करें और रिमाइंडर भेजें',
      'व्यस्त सीजन में उपकरण प्रतीक्षा सूची संभालें',
    ],
  },
  {
    role: 'farmer',
    icon: UserCheck,
    titleEn: 'Farmer',
    titleHi: 'किसान',
    mainEn: 'Lets you inspect any farmer’s bookings, queue position, bills, and dues.',
    mainHi: 'किसी भी किसान की बुकिंग, कतार नंबर और बिल देखने की सुविधा।',
    featuresEn: [
      'Sign in with registered mobile number only — no password required',
      'Check active bookings, machine assignments & queue order',
      'Review work proofs, itemized 0% GST bills & payment history',
      'Check total khata due & demo QR preview',
    ],
    featuresHi: [
      'केवल पंजीकृत मोबाइल नंबर से प्रवेश — पासवर्ड की आवश्यकता नहीं',
      'अपनी बुकिंग, मशीन और कतार स्थिति देखें',
      'कार्य प्रमाण, 0% GST बिल और भुगतान इतिहास देखें',
      'कुल बकाया खाता व डेमो QR प्रीव्यू देखें',
    ],
  },
];

export function RoleGuideModal({
  lang,
  onClose,
  onSelectRole,
}: {
  lang: Language;
  onClose: () => void;
  onSelectRole: (role: UserRole) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Role Guide', 'भूमिका मार्गदर्शिका')}
    >
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-4xl max-h-[88vh] flex flex-col bg-[var(--bg-surface)] border border-[var(--line-hairline)] rounded-2xl shadow-2xl panel-reveal overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 hairline-b shrink-0">
          <div>
            <h2 className="font-display text-xl font-semibold text-[var(--ink-primary)]">
              {tr(lang, 'Role Guide', 'भूमिका मार्गदर्शिका')}
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              {tr(
                lang,
                'What each account can do and its main responsibility in Dharti Agri.',
                'हर खाते की मुख्य जिम्मेदारी और उसमें उपलब्ध प्रमुख सुविधाएं।'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] cursor-pointer transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Role Grid */}
        <div className="flex-1 overflow-y-auto px-5 py-5 bg-[var(--bg-canvas)]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ROLE_GUIDE.map((item) => {
              const Icon = item.icon;
              const features = lang === 'hi' ? item.featuresHi : item.featuresEn;
              return (
                <div
                  key={item.role}
                  className="surface-card p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-[var(--accent-forest-soft)] text-[var(--accent-forest)] flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <h3 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                          {lang === 'hi' ? item.titleHi : item.titleEn}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectRole(item.role);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-forest)] hover:underline cursor-pointer"
                      >
                        {tr(lang, 'Select', 'चुनें')}
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-[var(--ink-muted)]">
                        {tr(lang, 'Main function', 'मुख्य कार्य')}
                      </div>
                      <p className="text-xs font-medium text-[var(--ink-primary)] leading-relaxed">
                        {lang === 'hi' ? item.mainHi : item.mainEn}
                      </p>
                    </div>

                    <div className="space-y-1.5 pt-2 hairline-t">
                      <div className="text-[11px] font-medium text-[var(--ink-muted)]">
                        {tr(lang, 'Features provided', 'उपलब्ध सुविधाएं')}
                      </div>
                      <ul className="space-y-1.5">
                        {features.map((f) => (
                          <li
                            key={f}
                            className="text-xs text-[var(--ink-secondary)] leading-relaxed flex items-start gap-2"
                          >
                            <span className="mt-1.5 w-1 h-1 rounded-full bg-[var(--accent-forest)] shrink-0" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-5 py-3 bg-[var(--bg-surface)] hairline-t shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary py-1.5 px-4 text-xs"
          >
            {tr(lang, 'Close', 'बंद करें')}
          </button>
        </div>
      </div>
    </div>
  );
}
