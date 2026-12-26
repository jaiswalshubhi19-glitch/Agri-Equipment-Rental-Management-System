import {
  PhoneIncoming,
  CalendarRange,
  Smartphone,
  Package,
  Wrench,
  ReceiptIndianRupee,
  Users,
  BarChart3,
  Settings,
  UserCheck,
  CloudRain,
  AlertTriangle,
} from 'lucide-react';
import { evaluateServiceDue, formatINR } from '../shared/business.ts';
import type { DatabaseState, Language, UserRole } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

interface HubCard {
  id: string;
  titleEn: string;
  titleHi: string;
  descEn: string;
  descHi: string;
  stat: string;
  statTone?: 'ok' | 'warn' | 'crit' | 'neutral';
  icon: typeof PhoneIncoming;
}

export function OverviewView({
  db,
  lang,
  role,
  onNavigate,
}: {
  db: DatabaseState;
  lang: Language;
  role: UserRole;
  displayName?: string;
  onNavigate: (view: string) => void;
}) {
  const openEnquiries = db.enquiries.filter((e) => e.status === 'new' || e.status === 'draft_ready').length;
  const activeBookings = db.bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'done').length;
  const unassigned = db.bookings.filter((b) => b.status === 'requested').length;
  const activeOperators = db.operators.filter((o) => !o.on_leave).length;
  const totalDues = db.invoices.reduce((s, i) => s + i.balance, 0);
  const seasonRevenue = db.invoices.reduce((s, i) => s + i.total, 0);
  const pendingSubsidy = db.subsidy_claims.reduce((s, c) => s + (c.claim_amount - c.received_amount), 0);
  const unpaidEmis = db.loan_emis.filter((e) => !e.paid).reduce((s, e) => s + e.amount, 0);
  const overdueTools = db.tool_checkouts.filter(
    (c) => c.status === 'out' && new Date(`${c.due_date}T23:59:59`).getTime() < Date.now()
  ).length;
  const toolsOut = db.tool_checkouts.filter((c) => c.status === 'out').length;
  const toolsFree = db.tools.filter((t) => t.status === 'in_store').length;
  const serviceAlerts = db.machines.filter(
    (m) => evaluateServiceDue(m, db.settings.service_warning_pct).status !== 'ok'
  ).length;
  const openBreakdowns = db.breakdowns.filter((b) => b.status !== 'resolved').length;
  const lowSpares = db.spare_parts.filter((p) => p.stock_qty <= p.min_qty).length;
  const dieselAnomalies = db.diesel_logs.filter((d) => d.anomaly).length;

  const pillClass = (tone?: string) => {
    if (tone === 'crit') return 'status-pill status-pill-crit';
    if (tone === 'warn') return 'status-pill status-pill-warn';
    if (tone === 'ok') return 'status-pill status-pill-ok';
    return 'status-pill status-pill-neutral';
  };

  const rainAlertActive = db.settings.current_rainfall_mm >= db.settings.rain_alert_mm_threshold;

  const toneClass = (tone?: string) => {
    if (tone === 'crit') return 'text-[var(--state-crit)]';
    if (tone === 'warn') return 'text-[var(--state-warn)]';
    if (tone === 'ok') return 'text-[var(--state-ok)]';
    return 'text-[var(--ink-secondary)]';
  };

  // Distinct role titles, subtitles, KPIs, and cards!
  let title = tr(lang, 'Owner Business Overview', 'मालिक व्यवसाय सारांश');
  let subtitle = tr(
    lang,
    'Focus on revenue, khata dues, machine profitability, subsidy claims, and loan EMIs.',
    'कमाई, बकाया खाता, मशीन लाभ, सब्सिडी और लोन EMI की स्थिति।'
  );
  let kpis: Array<{ label: string; value: string; tone: string }> = [];
  let cards: HubCard[] = [];

  if (role === 'owner') {
    kpis = [
      { label: tr(lang, 'Total Billed (0% GST)', 'कुल बिल राशि (0% GST)'), value: formatINR(seasonRevenue), tone: 'ok' },
      { label: tr(lang, 'Outstanding Khata', 'बकाया डिजिटल खाता'), value: formatINR(totalDues), tone: totalDues > 0 ? 'warn' : 'ok' },
      { label: tr(lang, 'Pending 40% Subsidy', 'लंबित 40% सब्सिडी'), value: formatINR(pendingSubsidy), tone: 'neutral' },
      { label: tr(lang, 'Upcoming Loan EMIs', 'आगामी लोन EMI'), value: formatINR(unpaidEmis), tone: unpaidEmis > 0 ? 'warn' : 'ok' },
    ];
    cards = [
      {
        id: 'analytics',
        titleEn: 'Profit, Diesel & Subsidy',
        titleHi: 'लाभ, डीज़ल व सब्सिडी',
        descEn: 'Compare income vs running cost per machine, diesel alerts, and village ageing.',
        descHi: 'हर मशीन का लाभ-खर्च, डीज़ल अलर्ट व गाँव अनुसार बकाया।',
        stat: dieselAnomalies > 0 ? `${dieselAnomalies} diesel alert` : `${db.machines.length} machines`,
        statTone: dieselAnomalies > 0 ? 'crit' : 'ok',
        icon: BarChart3,
      },
      {
        id: 'billing',
        titleEn: 'Invoices, UPI & Khata',
        titleHi: 'बिल, UPI व खाता',
        descEn: 'Track unpaid balances, promise dates, WhatsApp reminders, and operator pay.',
        descHi: 'बकाया बिल, वादा तिथि, रिमाइंडर व ऑपरेटर वेतन।',
        stat: `${formatINR(totalDues)} due`,
        statTone: totalDues > 0 ? 'warn' : 'ok',
        icon: ReceiptIndianRupee,
      },
      {
        id: 'portal',
        titleEn: 'Check Farmer Account',
        titleHi: 'किसी किसान का डेटा',
        descEn: 'Inspect any particular farmer’s bookings, queue position, and balance.',
        descHi: 'किसी भी किसान की बुकिंग, कतार और बिल देखें।',
        stat: `${db.farmers.length} farmers`,
        statTone: 'neutral',
        icon: UserCheck,
      },
      {
        id: 'maintenance',
        titleEn: 'Fleet Health & Breakdowns',
        titleHi: 'मशीन स्थिति व खराबी',
        descEn: 'Monitor overdue service intervals, repair downtime, and spare parts.',
        descHi: 'सर्विस समय, खराबी व स्पेयर पार्ट्स स्टॉक।',
        stat: openBreakdowns > 0 ? `${openBreakdowns} breakdown` : `${serviceAlerts} due`,
        statTone: openBreakdowns > 0 ? 'crit' : serviceAlerts > 0 ? 'warn' : 'ok',
        icon: Wrench,
      },
      {
        id: 'settings',
        titleEn: 'Rates, Audit & Themes',
        titleHi: 'दरें, ऑडिट व थीम',
        descEn: 'Update rental rates, check override audit logs, and customize appearance.',
        descHi: 'किराया दरें, ऑडिट लॉग व ऐप थीम बदलें।',
        stat: `${db.audit_logs.length} logs`,
        statTone: 'neutral',
        icon: Settings,
      },
    ];
  } else if (role === 'manager') {
    title = tr(lang, 'Manager Dispatch Desk', 'मैनेजर डिस्पैच डेस्क');
    subtitle = tr(
      lang,
      'Handle incoming farmer calls, assign conflict-free machine slots, and keep the daily queue moving.',
      'आने वाली कॉल, बिना टकराव के मशीन स्लॉट और आज की कतार संभालें।'
    );
    kpis = [
      { label: tr(lang, 'New Calls / Voice Notes', 'नई पूछताछ / कॉल'), value: String(openEnquiries), tone: openEnquiries > 0 ? 'warn' : 'ok' },
      { label: tr(lang, 'Needs Machine Slot', 'स्लॉट आवंटन बाकी'), value: String(unassigned), tone: unassigned > 0 ? 'warn' : 'ok' },
      { label: tr(lang, 'Operators Available', 'उपलब्ध ऑपरेटर'), value: `${activeOperators}/${db.operators.length}`, tone: 'ok' },
      { label: tr(lang, 'Overdue Tools', 'विलंबित उपकरण'), value: String(overdueTools), tone: overdueTools > 0 ? 'crit' : 'ok' },
    ];
    cards = [
      {
        id: 'intake',
        titleEn: 'Enquiries & Voice Intake',
        titleHi: 'पूछताछ व नई बुकिंग',
        descEn: 'Convert missed calls, Hindi voice notes, and sarpanch group requests into bookings.',
        descHi: 'मिस्ड कॉल, वॉयस नोट व सरपंच समूह बुकिंग दर्ज करें।',
        stat: `${openEnquiries} pending`,
        statTone: openEnquiries > 0 ? 'warn' : 'ok',
        icon: PhoneIncoming,
      },
      {
        id: 'schedule',
        titleEn: 'Scheduler & Fair Queue',
        titleHi: 'शेड्यूल व FIFO कतार',
        descEn: 'Assign machines and operators, trigger rain delays, and audit queue overrides.',
        descHi: 'मशीन स्लॉट आवंटित करें, वर्षा देरी लागू करें।',
        stat: `${activeBookings} active`,
        statTone: unassigned > 0 ? 'warn' : 'ok',
        icon: CalendarRange,
      },
      {
        id: 'farmers',
        titleEn: 'Farmers & Fields',
        titleHi: 'किसान व खेत सूची',
        descEn: 'Add new farmers, convert bigha to acres once, and import CSV sheets.',
        descHi: 'नए किसान जोड़ें, बीघा को एकड़ में सेव करें।',
        stat: `${db.farmers.length} farmers`,
        statTone: 'neutral',
        icon: Users,
      },
      {
        id: 'tools',
        titleEn: 'Small Tools Desk',
        titleHi: 'छोटे उपकरण डेस्क',
        descEn: 'Track battery sprayers, water pumps, deposits, and overdue reminders.',
        descHi: 'स्प्रेयर व पंप वितरण, जमा और प्रतीक्षा सूची।',
        stat: overdueTools > 0 ? `${overdueTools} overdue` : `${toolsFree} free`,
        statTone: overdueTools > 0 ? 'crit' : 'ok',
        icon: Package,
      },
      {
        id: 'operator',
        titleEn: 'Operator Field Feed',
        titleHi: 'ऑपरेटर फील्ड ऐप',
        descEn: 'Check active job cards, stuck-time deductions, and diesel fills.',
        descHi: 'जॉब कार्ड, फँसने का समय व डीज़ल लॉग देखें।',
        stat: `${db.job_cards.length} locked`,
        statTone: 'neutral',
        icon: Smartphone,
      },
      {
        id: 'portal',
        titleEn: 'Check Farmer Account',
        titleHi: 'किसी किसान का डेटा',
        descEn: 'Quickly look up any farmer’s queue number, jobs, and due balance.',
        descHi: 'किसी किसान की कतार और बिल तुरंत देखें।',
        stat: tr(lang, 'Lookup', 'खोजें'),
        statTone: 'neutral',
        icon: UserCheck,
      },
    ];
  } else if (role === 'mechanic') {
    title = tr(lang, 'Workshop Overview', 'वर्कशॉप सारांश');
    subtitle = tr(
      lang,
      'Resolve active breakdowns, keep engine-hour services on time, and restock low spare parts.',
      'मशीन खराबी ठीक करें, समय पर सर्विस करें और कम पार्ट्स मंगवाएं।'
    );
    kpis = [
      { label: tr(lang, 'Open Breakdowns', 'सक्रिय खराबी'), value: String(openBreakdowns), tone: openBreakdowns > 0 ? 'crit' : 'ok' },
      { label: tr(lang, 'Service Alerts', 'सर्विस अलर्ट'), value: String(serviceAlerts), tone: serviceAlerts > 0 ? 'warn' : 'ok' },
      { label: tr(lang, 'Low Stock Parts', 'कम स्टॉक पार्ट्स'), value: String(lowSpares), tone: lowSpares > 0 ? 'crit' : 'ok' },
      { label: tr(lang, 'Total Fleet', 'कुल मशीनें'), value: String(db.machines.length), tone: 'neutral' },
    ];
    cards = [
      {
        id: 'maintenance',
        titleEn: 'Service, Breakdowns & Spares',
        titleHi: 'सर्विस, खराबी व पार्ट्स',
        descEn: 'Mark repairs complete, log engine-hour service, and adjust spare stock.',
        descHi: 'खराबी ठीक करें, सर्विस दर्ज करें व स्टॉक अपडेट करें।',
        stat: openBreakdowns > 0 ? `${openBreakdowns} open` : 'All running',
        statTone: openBreakdowns > 0 ? 'crit' : 'ok',
        icon: Wrench,
      },
      {
        id: 'settings',
        titleEn: 'Appearance & Theme',
        titleHi: 'थीम व दिखावट',
        descEn: 'Switch light/dark theme, font style, and text size.',
        descHi: 'लाइट/डार्क थीम और फ़ॉन्ट बदलें।',
        stat: tr(lang, 'Customize', 'बदलें'),
        statTone: 'neutral',
        icon: Settings,
      },
    ];
  } else if (role === 'operator') {
    title = tr(lang, 'Operator Field Overview', 'ऑपरेटर फील्ड सारांश');
    subtitle = tr(
      lang,
      'Open the Operator Field App to log hour meters, stuck time, field photos, diesel fills, and breakdowns.',
      'मीटर रीडिंग, फँसने का समय, फोटो और डीज़ल दर्ज करने के लिए ऑपरेटर ऐप खोलें।'
    );
    kpis = [
      { label: tr(lang, 'Active Jobs', 'सक्रिय कार्य'), value: String(activeBookings), tone: 'ok' },
      { label: tr(lang, 'Locked Cards', 'पूर्ण जॉब कार्ड'), value: String(db.job_cards.length), tone: 'neutral' },
      { label: tr(lang, 'Fleet Ready', 'उपलब्ध मशीनें'), value: String(db.machines.filter((m) => m.status === 'available').length), tone: 'ok' },
      { label: tr(lang, 'Open Breakdowns', 'खुली खराबी'), value: String(openBreakdowns), tone: openBreakdowns > 0 ? 'crit' : 'ok' },
    ];
    cards = [
      {
        id: 'operator',
        titleEn: 'Operator Field App',
        titleHi: 'ऑपरेटर फील्ड ऐप',
        descEn: 'Record job cards offline/online, track stuck timer, and capture farmer sign-off.',
        descHi: 'ऑफ़लाइन/ऑनलाइन जॉब कार्ड, टाइमर व किसान सहमति दर्ज करें।',
        stat: `${activeBookings} active`,
        statTone: 'ok',
        icon: Smartphone,
      },
      {
        id: 'settings',
        titleEn: 'Appearance & Theme',
        titleHi: 'थीम व दिखावट',
        descEn: 'Switch light/dark theme, font style, and text size.',
        descHi: 'लाइट/डार्क थीम और फ़ॉन्ट बदलें।',
        stat: tr(lang, 'Customize', 'बदलें'),
        statTone: 'neutral',
        icon: Settings,
      },
    ];
  } else if (role === 'farmer') {
    title = tr(lang, 'Farmer Account Overview', 'किसान खाता सारांश');
    subtitle = tr(
      lang,
      'Check your active bookings, work proofs, zero-GST bills, and khata balance.',
      'अपनी बुकिंग, कार्य प्रमाण, 0% GST बिल और खाता बकाया देखें।'
    );
    kpis = [
      { label: tr(lang, 'My Bookings', 'मेरी बुकिंग'), value: String(db.bookings.length), tone: 'ok' },
      { label: tr(lang, 'Work Proofs', 'कार्य प्रमाण'), value: String(db.job_cards.length), tone: 'neutral' },
      { label: tr(lang, 'Bills', 'कुल बिल'), value: String(db.invoices.length), tone: 'neutral' },
      { label: tr(lang, 'Total Due', 'कुल बकाया'), value: formatINR(totalDues), tone: totalDues > 0 ? 'warn' : 'ok' },
    ];
    cards = [
      {
        id: 'portal',
        titleEn: 'My Bookings & Bills',
        titleHi: 'मेरी बुकिंग व बिल',
        descEn: 'View queue numbers, stuck-time deductions, itemized bills, and payment history.',
        descHi: 'कतार नंबर, कार्य प्रमाण, बिल और भुगतान इतिहास देखें।',
        stat: `${db.bookings.length} jobs`,
        statTone: 'ok',
        icon: UserCheck,
      },
      {
        id: 'settings',
        titleEn: 'Appearance & Theme',
        titleHi: 'थीम व दिखावट',
        descEn: 'Switch light/dark theme, font style, and text size.',
        descHi: 'लाइट/डार्क थीम और फ़ॉन्ट बदलें।',
        stat: tr(lang, 'Customize', 'बदलें'),
        statTone: 'neutral',
        icon: Settings,
      },
    ];
  } else {
    // Storekeeper
    title = tr(lang, 'Tools Desk Overview', 'उपकरण डेस्क सारांश');
    subtitle = tr(
      lang,
      'Issue sprayers and water pumps with ₹1,000 deposits, settle late returns, and manage the waitlist.',
      'स्प्रेयर और पानी पंप जारी करें, वापसी निपटाएं और प्रतीक्षा सूची देखें।'
    );
    kpis = [
      { label: tr(lang, 'Available Now', 'उपलब्ध उपकरण'), value: String(toolsFree), tone: 'ok' },
      { label: tr(lang, 'Checked Out', 'बाहर गए उपकरण'), value: String(toolsOut), tone: 'neutral' },
      { label: tr(lang, 'Overdue Returns', 'विलंबित वापसी'), value: String(overdueTools), tone: overdueTools > 0 ? 'crit' : 'ok' },
      { label: tr(lang, 'Waitlist', 'प्रतीक्षा सूची'), value: String(db.tool_waitlist.length), tone: 'warn' },
    ];
    cards = [
      {
        id: 'tools',
        titleEn: 'Small Tools Desk',
        titleHi: 'छोटे उपकरण डेस्क',
        descEn: 'Check tools out/in, calculate late fees and damage deductions, and send reminders.',
        descHi: 'उपकरण जारी/वापस करें, विलंब शुल्क व रसीद भेजें।',
        stat: overdueTools > 0 ? `${overdueTools} overdue` : `${toolsFree} ready`,
        statTone: overdueTools > 0 ? 'crit' : 'ok',
        icon: Package,
      },
      {
        id: 'settings',
        titleEn: 'Appearance & Theme',
        titleHi: 'थीम व दिखावट',
        descEn: 'Switch light/dark theme, font style, and text size.',
        descHi: 'लाइट/डार्क थीम और फ़ॉन्ट बदलें।',
        stat: tr(lang, 'Customize', 'बदलें'),
        statTone: 'neutral',
        icon: Settings,
      },
    ];
  }

  return (
    <div className="space-y-7">
      <div className="pb-5 hairline-b space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-[var(--ink-secondary)] max-w-2xl">{subtitle}</p>
      </div>

      {/* Live Operational Attention Strip (only when actionable threshold triggers) */}
      {((rainAlertActive && (role === 'owner' || role === 'manager')) ||
        (openBreakdowns > 0 && (role === 'owner' || role === 'manager' || role === 'mechanic'))) && (
        <div className="surface-card p-4 bg-[var(--state-warn-bg)] border-[var(--state-warn)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 text-xs sm:text-sm">
            {rainAlertActive ? (
              <CloudRain className="w-4 h-4 text-[var(--state-warn)] shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[var(--state-crit)] shrink-0 mt-0.5 sm:mt-0" />
            )}
            <div className="space-y-0.5">
              {rainAlertActive && (role === 'owner' || role === 'manager') && (
                <p className="font-medium text-[var(--ink-primary)]">
                  {tr(
                    lang,
                    `Heavy rain alert (${db.settings.current_rainfall_mm} mm ≥ ${db.settings.rain_alert_mm_threshold} mm threshold) — field slots may need +1 day shift.`,
                    `भारी वर्षा चेतावनी (${db.settings.current_rainfall_mm} मिमी) — बुकिंग +1 दिन आगे बढ़ाई जा सकती है।`
                  )}
                </p>
              )}
              {openBreakdowns > 0 && (role === 'owner' || role === 'manager' || role === 'mechanic') && (
                <p className="text-xs text-[var(--ink-secondary)]">
                  {tr(
                    lang,
                    `${openBreakdowns} machine breakdown ticket open; ${serviceAlerts} unit(s) near or past service hours.`,
                    `${openBreakdowns} मशीन खराबी टिकट खुला है; ${serviceAlerts} मशीन सर्विस अलर्ट पर हैं।`
                  )}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {rainAlertActive && role === 'manager' && (
              <button type="button" onClick={() => onNavigate('schedule')} className="btn-secondary py-1.5 px-3 text-xs">
                {tr(lang, 'Open Scheduler', 'शेड्यूल खोलें')}
              </button>
            )}
            {openBreakdowns > 0 && (role === 'owner' || role === 'mechanic') && (
              <button type="button" onClick={() => onNavigate('maintenance')} className="btn-secondary py-1.5 px-3 text-xs">
                {tr(lang, 'Inspect Maintenance', 'मरम्मत देखें')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Role-Specific 4 KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="surface-card p-4 sm:p-5"
          >
            <p className="text-xs text-[var(--ink-muted)]">{k.label}</p>
            <p className={`font-mono-num text-xl sm:text-3xl font-semibold mt-1.5 ${toneClass(k.tone)}`}>
              {k.value}
            </p>
          </div>
        ))}
      </div>

      {/* Role-Specific Section Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              onClick={() => onNavigate(card.id)}
              className="card-interactive p-5 text-left flex flex-col justify-between gap-3 min-h-[136px]"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-lg bg-[var(--accent-forest-soft)] text-[var(--accent-forest)] flex items-center justify-center shrink-0">
                    <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                  </div>
                  <span className={`font-mono-num ${pillClass(card.statTone)}`}>
                    {card.stat}
                  </span>
                </div>
                <div>
                  <div className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                    {lang === 'hi' ? card.titleHi : card.titleEn}
                  </div>
                  <p className="text-xs text-[var(--ink-secondary)] mt-1 leading-relaxed">
                    {lang === 'hi' ? card.descHi : card.descEn}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
