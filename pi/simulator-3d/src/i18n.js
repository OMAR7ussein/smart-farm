// All the page's texts: Egyptian colloquial Arabic (like the website) and English.
export const texts = {
  ar: {
    title: 'محاكي الماكيت 3D',
    quality: 'الجودة',
    q: { auto: 'تلقائي', autoIs: 'تلقائي ({q})', high: 'عالية', medium: 'متوسطة', low: 'قليلة', dropped: 'الرسم كان تقيل على الجهاز، فنزّلنا الجودة لـ "{q}". تقدر تغيّرها من فوق.' },
    themeDark: 'غامق',
    themeLight: 'فاتح',
    otherLang: 'English',
    hint: 'اسحب عشان تلف، العجلة للزوم، ودوس على أي حتة عشان تقرّب عليها.',
    connecting: 'بيتوصل بالمحاكي…',
    noSim: 'المحاكي مش شغال. شغّل run.py وبعدين الصفحة هتتوصل لوحدها.',
    status: { online: 'الجهاز متصل بالموقع', offline: 'الجهاز مش متصل', netDown: 'النت مقطوع (تجربة)', noSim: 'المحاكي مش شغال' },
    views: { full: 'الماكيت كله', top: 'من فوق', plot: 'حوض {n}', tank: 'التانك والطلمبة', box: 'صندوق التحكم' },
    live: {
      title: 'اللي بيحصل دلوقتي',
      flow: 'التدفق',
      lpm: '{v} لتر/دقيقة',
      flowSensorSays: 'الحساس بيقول {v}',
      run: 'الري',
      noRun: 'مفيش ري شغال',
      runValue: 'حوض {plot} — {source}، {liters} لتر لحد دلوقتي',
      cycle: 'دورة أوتوماتيك',
      cycleValue: 'حوض {plot}: دفعة {pulses} من {max}، الهدف {target}٪',
      soak: 'مستني الميه تتشرب: {s} ث',
      pulsing: 'الدفعة شغالة',
      tank: 'التانك',
      tankValue: '{liters} من {capacity} لتر',
      tankSensorSays: 'الحساس بيقول {v}٪',
      tankSensorDead: 'حساس التانك مش بيرد',
      plots: 'رطوبة الأحواض',
      dead: 'الحساس واقف',
      pump: 'الطلمبة',
      on: 'شغالة',
      off: 'واقفة',
      speed: 'سرعة الوقت ×{v}',
    },
    source: { manual: 'يدوي', timed: 'بالوقت', auto: 'أوتوماتيك', schedule: 'بالمواعيد' },
    mode: { manual: 'يدوي', auto: 'أوتوماتيك' },
    controls: {
      title: 'التحكم للتجربة',
      note: 'كل حاجة هنا بتغيّر الهاردوير المتشبّه بس، والراسبيري والموقع بيتصرفوا كأنه جهاز حقيقي.',
      moisture: 'رطوبة الأحواض',
      plotN: 'حوض {n}',
      tank: 'التانك',
      fill: 'املا التانك',
      empty: 'فضّي التانك',
      faults: 'الأعطال',
      noWater: 'مفيش ميه (ماسورة مسدودة)',
      flowSensor: 'حساس التدفق بايظ (الميه ماشية بس مش بيعد)',
      pump: 'الطلمبة بايظة',
      tankSensor: 'حساس التانك بايظ',
      moistureSensors: 'حساسات الرطوبة الواقفة',
      network: 'النت',
      netCut: 'اقطع النت',
      netRestore: 'رجّع النت',
      netNote: 'لما النت يتقطع الراسبيري بيكمّل شغله ويحفظ البيانات، ولما يرجع بيبعتها.',
      speed: 'سرعة الوقت',
      speedNote: 'بتسرّع النشفان والتشرّب والتانك والتدفق بس. المواعيد بتفضل على الساعة الحقيقية.',
    },
    info: {
      size: 'المقاس (سم)',
      length: 'Ø{d}، الطول حوالي {l}',
      state: 'الحالة',
      open: 'مفتوح، الميه رايحة لحوض {n}',
      closed: 'مقفول',
      on: 'شغالة',
      off: 'واقفة',
      broken: 'بايظة (عطل تجربة)',
      flow: 'التدفق',
      runLiters: 'الري الحالي',
      moistureReal: 'الرطوبة الحقيقية',
      moistureSensor: 'الحساس بيقول',
      mode: 'الوضع',
      water: 'الميه',
      online: 'متصل',
      offline: 'مش متصل',
      close: 'اقفل',
    },
    errors: {
      bad_plot: 'رقم الحوض غلط.',
      bad_pct: 'الرطوبة لازم تكون من ٥ لـ ٩٥٪.',
      bad_fraction: 'مستوى التانك غلط.',
      bad_speed: 'السرعة لازم تكون ١ أو ١٠ أو ٦٠.',
      default: 'الأمر ده مينفعش.',
    },
  },
  en: {
    title: '3D maquette simulator',
    quality: 'Quality',
    q: { auto: 'Auto', autoIs: 'Auto ({q})', high: 'High', medium: 'Medium', low: 'Low', dropped: 'Rendering was too slow on this device, so the quality dropped to "{q}". You can change it at the top.' },
    themeDark: 'Dark',
    themeLight: 'Light',
    otherLang: 'العربية',
    hint: 'Drag to orbit, scroll to zoom, click any part to focus on it.',
    connecting: 'Connecting to the simulator…',
    noSim: "The simulator isn't running. Start run.py and this page connects by itself.",
    status: { online: 'Device online', offline: 'Device offline', netDown: 'Network cut (test)', noSim: 'Simulator not running' },
    views: { full: 'Whole maquette', top: 'Top', plot: 'Plot {n}', tank: 'Tank & pump', box: 'Control box' },
    live: {
      title: 'Happening now',
      flow: 'Flow',
      lpm: '{v} L/min',
      flowSensorSays: 'sensor says {v}',
      run: 'Watering',
      noRun: 'Nothing running',
      runValue: 'Plot {plot} — {source}, {liters} L so far',
      cycle: 'Automatic cycle',
      cycleValue: 'Plot {plot}: pulse {pulses} of {max}, target {target}%',
      soak: 'Waiting for the water to soak in: {s} s',
      pulsing: 'Pulse running',
      tank: 'Tank',
      tankValue: '{liters} of {capacity} L',
      tankSensorSays: 'sensor says {v}%',
      tankSensorDead: 'Tank sensor not answering',
      plots: 'Plot moisture',
      dead: 'Sensor dead',
      pump: 'Pump',
      on: 'On',
      off: 'Off',
      speed: 'Time speed ×{v}',
    },
    source: { manual: 'manual', timed: 'timed', auto: 'automatic', schedule: 'schedule' },
    mode: { manual: 'manual', auto: 'automatic' },
    controls: {
      title: 'Test controls',
      note: 'Everything here changes the simulated hardware only; the Pi and the website react as with a real device.',
      moisture: 'Plot moisture',
      plotN: 'Plot {n}',
      tank: 'Tank',
      fill: 'Fill the tank',
      empty: 'Empty the tank',
      faults: 'Faults',
      noWater: 'No water (blocked pipe)',
      flowSensor: 'Flow sensor broken (water flows, no pulses)',
      pump: 'Pump broken',
      tankSensor: 'Tank sensor broken',
      moistureSensors: 'Dead moisture sensors',
      network: 'Network',
      netCut: 'Cut the network',
      netRestore: 'Restore the network',
      netNote: 'While the network is down the Pi keeps working and stores its data; it sends it when the network is back.',
      speed: 'Time speed',
      speedNote: 'Speeds up drying, soaking, the tank and the flow only. Schedules stay on the real clock.',
    },
    info: {
      size: 'Size (cm)',
      length: 'Ø{d}, length ≈ {l}',
      state: 'State',
      open: 'Open, water goes to plot {n}',
      closed: 'Closed',
      on: 'On',
      off: 'Off',
      broken: 'Broken (test fault)',
      flow: 'Flow',
      runLiters: 'Current run',
      moistureReal: 'Real moisture',
      moistureSensor: 'Sensor says',
      mode: 'Mode',
      water: 'Water',
      online: 'Online',
      offline: 'Offline',
      close: 'Close',
    },
    errors: {
      bad_plot: 'Wrong plot number.',
      bad_pct: 'Moisture must be 5–95%.',
      bad_fraction: 'Wrong tank level.',
      bad_speed: 'Speed must be 1, 10 or 60.',
      default: "That command isn't allowed.",
    },
  },
}

let lang = localStorage.getItem('sim3d.lang') === 'en' ? 'en' : 'ar'
const listeners = new Set()

export const getLang = () => lang
export function setLang(l) {
  lang = l
  localStorage.setItem('sim3d.lang', l)
  document.documentElement.lang = l
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr'
  listeners.forEach((f) => f())
}
export const onLang = (f) => listeners.add(f)

/** t('live.lpm', { v: 1.8 }) */
export function t(key, vars = {}) {
  const v = key.split('.').reduce((o, k) => o?.[k], texts[lang]) ?? key
  return typeof v === 'string' ? v.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : v
}

/** Numbers in the page's language (Arabic-Indic digits in Arabic, like the website). */
export function num(v, digits = 0) {
  if (v === null || v === undefined) return '—'
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)
}

/** 42٪ / 42% */
export const pct = (v, digits = 0) => (v === null || v === undefined ? '—' : `${num(v, digits)}${lang === 'ar' ? '٪' : '%'}`)
