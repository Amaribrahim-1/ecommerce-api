// The only place where governorate codes are written. Addresses (P2-T09) and
// shipping zones (P4-T01) both read them from here, because a zone finds an
// address by this exact string: two spellings of one governorate would mean
// "no delivery there".
//
// The stored value is a stable English code, never a display name (same idea
// as roles and order statuses): a label map (for example Arabic names) can be
// added later without touching stored data.
//
// The 27 governorates as listed in ISO 3166-2:EG (Helwan and 6th of October
// were merged back into Cairo and Giza in 2011). Sorted by code.
// An array, so it can be passed straight to a Mongoose `enum` and `z.enum()`.
// Frozen, so no code can add a governorate by mistake.
export const GOVERNORATES = Object.freeze([
  'alexandria', // الإسكندرية
  'aswan', // أسوان
  'asyut', // أسيوط
  'beheira', // البحيرة
  'beni_suef', // بني سويف
  'cairo', // القاهرة
  'dakahlia', // الدقهلية
  'damietta', // دمياط
  'faiyum', // الفيوم
  'gharbia', // الغربية
  'giza', // الجيزة
  'ismailia', // الإسماعيلية
  'kafr_el_sheikh', // كفر الشيخ
  'luxor', // الأقصر
  'matrouh', // مطروح
  'minya', // المنيا
  'monufia', // المنوفية
  'new_valley', // الوادي الجديد
  'north_sinai', // شمال سيناء
  'port_said', // بورسعيد
  'qalyubia', // القليوبية
  'qena', // قنا
  'red_sea', // البحر الأحمر
  'sharqia', // الشرقية
  'sohag', // سوهاج
  'south_sinai', // جنوب سيناء
  'suez', // السويس
]);
