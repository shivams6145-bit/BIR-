import React, { useMemo, useState } from 'react';
import {
  Zap,
  Droplets,
  Hammer,
  Paintbrush,
  Wind,
  Sparkles,
  CarFront,
  Home as HomeIcon,
  Sprout,
  Tractor,
  HardHat,
  Truck,
  Search,
  ArrowRight,
  ShoppingBag,
  Wrench,
  MapPin,
  X,
  Smartphone,
  Laptop,
  Tv,
  ShoppingBasket,
  UtensilsCrossed,
  Shirt,
  GraduationCap,
  Briefcase,
  ShieldAlert,
} from 'lucide-react';
import { Category, ServiceItem } from '../types';

export interface QuickCategoryItem {
  id: string;
  label: string;
  labelHi: string;
  query: string;
  targetTab: 'workers' | 'machines' | 'services' | 'shop' | 'ride';
  Icon: React.ComponentType<{ className?: string }>;
  image: string;
  subtitle: string;
}

export const QUICK_MARKETPLACE_CATEGORIES: QuickCategoryItem[] = [
  { id: 'qc_mob_elec', label: 'Mobile & Electronics', labelHi: 'मोबाइल व इलेक्ट्रॉनिक्स', query: 'Mobile', targetTab: 'shop', Icon: Smartphone, image: '/src/assets/images/bir_resale_electronics_1796296789058.jpg', subtitle: 'Phones, accessories & tools' },
  { id: 'qc_mob_rep', label: 'Mobile Repair', labelHi: 'मोबाइल रिपेयर', query: 'Mobile', targetTab: 'workers', Icon: Wrench, image: '/src/assets/images/bir_repair_technician_1796296787609.jpg', subtitle: 'Screen, battery & charging fix' },
  { id: 'qc_lap_rep', label: 'Laptop & Computer Repair', labelHi: 'लैपटॉप व कंप्यूटर रिपेयर', query: 'Laptop', targetTab: 'workers', Icon: Laptop, image: '/src/assets/images/bir_repair_technician_1796296787609.jpg', subtitle: 'OS, RAM, hinge & keyboard' },
  { id: 'qc_tv_rep', label: 'TV & Appliance Repair', labelHi: 'टीवी व उपकरण रिपेयर', query: 'Appliance', targetTab: 'workers', Icon: Tv, image: '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg', subtitle: 'LED TV, washer & microwave' },
  { id: 'qc_ac', label: 'AC & Refrigerator Repair', labelHi: 'एसी व फ्रिज रिपेयर', query: 'AC', targetTab: 'workers', Icon: Wind, image: '/src/assets/images/hero_appliance_cleaning_1796036031856.jpg', subtitle: 'Cooling, gas refill & service' },
  { id: 'qc_elec', label: 'Electrician', labelHi: 'इलेक्ट्रीशियन', query: 'Electric', targetTab: 'workers', Icon: Zap, image: '/src/assets/images/hero_home_services_1796036031880.jpg', subtitle: 'Wiring, MCB, motors & fans' },
  { id: 'qc_plumb', label: 'Plumbing', labelHi: 'प्लंबिंग', query: 'Plumb', targetTab: 'workers', Icon: Droplets, image: '/src/assets/images/hero_home_services_1796036031880.jpg', subtitle: 'Pipes, taps, tanks & motor' },
  { id: 'qc_carp', label: 'Carpenter', labelHi: 'कारपेंटर / बढ़ई', query: 'Carpenter', targetTab: 'workers', Icon: Hammer, image: '/src/assets/images/cat_home_construction_1795840803463.jpg', subtitle: 'Doors, furniture & fittings' },
  { id: 'qc_paint', label: 'Painting', labelHi: 'पेंटिंग', query: 'Paint', targetTab: 'workers', Icon: Paintbrush, image: '/src/assets/images/cat_home_construction_1795840803463.jpg', subtitle: 'Interior, exterior & putty' },
  { id: 'qc_clean', label: 'Cleaning', labelHi: 'सफ़ाई सेवा', query: 'Clean', targetTab: 'workers', Icon: Sparkles, image: '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg', subtitle: 'Home, tank & office cleaning' },
  { id: 'qc_home_maint', label: 'Home Maintenance', labelHi: 'होम मेंटेनेंस', query: 'Mason', targetTab: 'workers', Icon: HomeIcon, image: '/src/assets/images/cat_home_construction_1795840803463.jpg', subtitle: 'Masonry, tiles & roof waterproofing' },
  { id: 'qc_bike_car', label: 'Bike & Car Repair', labelHi: 'बाइक व कार रिपेयर', query: 'Mechanic', targetTab: 'workers', Icon: CarFront, image: '/src/assets/images/bir_ride_vehicles_1796296787942.jpg', subtitle: 'Doorstep servicing & puncture' },
  { id: 'qc_veh_srv', label: 'Vehicle Services', labelHi: 'वाहन व कृषि सेवाएँ', query: 'Tractor', targetTab: 'machines', Icon: Tractor, image: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg', subtitle: 'Tractor, JCB & commercial rent' },
  { id: 'qc_grocery', label: 'Grocery & Daily Needs', labelHi: 'किराना व रोज़मर्रा', query: 'Kirana', targetTab: 'shop', Icon: ShoppingBasket, image: '/src/assets/images/bir_kirana_groceries_1796296787299.jpg', subtitle: 'Atta, dal, oil & dairy delivery' },
  { id: 'qc_food', label: 'Food & Tiffin', labelHi: 'खाना व टिफ़िन', query: 'Food', targetTab: 'shop', Icon: UtensilsCrossed, image: '/src/assets/images/food_biryani_thali_fresh_1796038760194.jpg', subtitle: 'Fresh thali, meals & snacks' },
  { id: 'qc_fashion', label: 'Fashion & Shopping', labelHi: 'फ़ैशन व शॉपिंग', query: 'Fashion', targetTab: 'shop', Icon: Shirt, image: '/src/assets/images/fashion_apparel_footwear_1796038760400.jpg', subtitle: 'Clothes, footwear & daily wear' },
  { id: 'qc_beauty', label: 'Beauty & Salon', labelHi: 'ब्यूटी व सैलून', query: 'Salon', targetTab: 'workers', Icon: Sparkles, image: '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg', subtitle: 'Home haircut, grooming & makeup' },
  { id: 'qc_edu', label: 'Education & Tutors', labelHi: 'शिक्षा व ट्यूशन', query: 'Tutor', targetTab: 'workers', Icon: GraduationCap, image: '/src/assets/images/brand_hero_marketplace_1795840803226.jpg', subtitle: 'Home tuition & skill classes' },
  { id: 'qc_prof', label: 'Professional Services', labelHi: 'प्रोफेशनल सेवाएँ', query: 'Tax', targetTab: 'workers', Icon: Briefcase, image: '/src/assets/images/brand_hero_marketplace_1795840803226.jpg', subtitle: 'Documentation, tax & design' },
  { id: 'qc_ride', label: 'Bike, Auto & Cab Rides', labelHi: 'बाइक, ऑटो व कैब राइड', query: '', targetTab: 'ride', Icon: CarFront, image: '/src/assets/images/bir_ride_vehicles_1796296787942.jpg', subtitle: 'Instant bike, auto & cab ride booking' },
  { id: 'qc_trans', label: 'Transport & Delivery', labelHi: 'ट्रांसपोर्ट व डिलीवरी', query: '', targetTab: 'ride', Icon: Truck, image: '/src/assets/images/bir_parcel_delivery_1796296789892.jpg', subtitle: 'Pickup, tempo & local shifting' },
  { id: 'qc_other', label: 'Other Local Services', labelHi: 'अन्य स्थानीय सेवाएँ', query: '', targetTab: 'workers', Icon: HardHat, image: '/src/assets/images/worker_avatar_verified_1795840804965.jpg', subtitle: 'Local helpers, events & agri' },
];

interface CategoriesViewProps {
  lang: string;
  categories: Category[];
  services: ServiceItem[];
  onSelectCategory: (cat: Category) => void;
  onQuickCategoryClick: (item: QuickCategoryItem) => void;
  onNavigate: (tab: string) => void;
}

export function CategoriesView({
  lang,
  categories,
  services,
  onSelectCategory,
  onQuickCategoryClick,
  onNavigate,
}: CategoriesViewProps) {
  const [filterText, setFilterText] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('ALL');

  const groups = useMemo(() => {
    const set = new Set<string>();
    categories.forEach((c) => set.add(c.group_name));
    return ['ALL', ...Array.from(set)];
  }, [categories]);

  const serviceCountByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    services.forEach((s) => {
      counts.set(s.category_id, (counts.get(s.category_id) || 0) + 1);
    });
    return counts;
  }, [services]);

  const filteredCategories = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return categories.filter((c) => {
      if (activeGroup !== 'ALL' && c.group_name !== activeGroup) return false;
      if (!q) return true;
      return `${c.name} ${c.description} ${c.group_name}`.toLowerCase().includes(q);
    });
  }, [categories, activeGroup, filterText]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0B132B] via-[#12204A] to-[#172554] text-white p-5 sm:p-7 shadow-md border border-blue-900/30">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              {lang === 'hi' ? 'सभी सेवा श्रेणियाँ' : 'Explore All Service Categories'}
            </h1>
            <p className="text-sm text-slate-200 max-w-2xl">
              {lang === 'hi'
                ? 'घर की मरम्मत, निर्माण, कृषि मशीनरी, और दैनिक कामगार एक ही स्थान पर चुनें।'
                : 'Browse verified technicians, skilled construction crews, agricultural machines, and local transport services across India.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('ride')}
              className="bir-press min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm"
            >
              <CarFront className="w-4 h-4" /> {lang === 'hi' ? 'राइड बुक करें' : 'Book Ride'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('workers')}
              className="bir-press min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Wrench className="w-4 h-4" /> {lang === 'hi' ? 'कामगार खोजें' : 'Find Workers'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('machines')}
              className="bir-press min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
            >
              <Tractor className="w-4 h-4" /> {lang === 'hi' ? 'मशीन किराया' : 'Rent Machinery'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="bir-press min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
            >
              <ShoppingBag className="w-4 h-4" /> {lang === 'hi' ? 'दुकान खोलें' : 'Open Shop'}
            </button>
          </div>
        </div>
      </section>

      {/* Emergency Mechanic SOS + Doorstep Electronics & Home Repair Strip */}
      <section className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-red-700 dark:text-red-300">
              <ShieldAlert className="w-4 h-4" />
              <span>{lang === 'hi' ? '24x7 रोडसाइड SOS' : '24x7 Roadside Breakdown SOS'}</span>
            </div>
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
              {lang === 'hi' ? 'बाइक / कार पंचर या बंद पड़ गई?' : 'Emergency Bike & Car Mechanic'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {lang === 'hi'
                ? 'तुरंत GPS लोकेशन भेजें, पास के मैकेनिक का ETA और साफ़ शुल्क देखें।'
                : 'Share GPS location and dispatch the nearest verified roadside mechanic with upfront callout pricing.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('emergency')}
            className="bir-press min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 self-start"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>{lang === 'hi' ? 'तुरंत मैकेनिक बुलाएँ →' : 'Dispatch Emergency Mechanic →'}</span>
          </button>
        </div>

        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {lang === 'hi' ? 'इलेक्ट्रॉनिक्स व होम रिपेयर (1 टैप)' : 'Doorstep Electronics & Home Repair'}
            </h2>
            <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              {lang === 'hi' ? 'सत्यापित टेक्नीशियन' : 'Verified Technicians'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                ['Mobile Repair', 'मोबाइल रिपेयर', 'Mobile', Smartphone],
                ['Laptop & PC', 'लैपटॉप रिपेयर', 'Laptop', Laptop],
                ['TV & Fridge', 'टीवी व फ्रिज', 'Appliance', Tv],
                ['AC Service', 'एसी सर्विस', 'AC', Wind],
                ['Electrician', 'इलेक्ट्रीशियन', 'Electric', Zap],
                ['Plumber', 'प्लंबर', 'Plumb', Droplets],
                ['RO Water Purifier', 'RO रिपेयर', 'RO', Droplets],
                ['Home Cleaning', 'घर सफ़ाई', 'Clean', Sparkles],
              ] as const
            ).map(([en, hi, query, Icon]) => (
              <button
                key={en}
                type="button"
                onClick={() =>
                  onQuickCategoryClick({
                    id: `rep_${en}`,
                    label: en,
                    labelHi: hi,
                    query,
                    targetTab: 'workers',
                    Icon,
                    image: '',
                    subtitle: '',
                  })
                }
                className="bir-press min-h-[46px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-blue-600 text-left flex items-center gap-2"
              >
                <Icon className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                  {lang === 'hi' ? hi : en}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 21 Quick Marketplace Categories */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'hi' ? 'लोकप्रिय सेवा श्रेणियाँ (21 सेवाएँ)' : 'All-in-One Marketplace Categories'}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="min-h-[38px] px-2 text-xs sm:text-sm font-semibold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 hover:underline"
          >
            <MapPin className="w-3.5 h-3.5" /> {lang === 'hi' ? 'पास का नक्शा' : 'Near Me Map'}
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {QUICK_MARKETPLACE_CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onQuickCategoryClick(item)}
              className="group bir-press bir-card-hover min-h-[84px] text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center gap-3 hover:border-blue-600 hover:shadow-sm"
            >
              <div className="w-13 h-13 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0">
                <img
                  src={item.image}
                  alt={lang === 'hi' ? item.labelHi : item.label}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {lang === 'hi' ? item.labelHi : item.label}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {item.subtitle}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Full Database Categories Directory */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'hi' ? `सभी ${categories.length} सेवा श्रेणियाँ` : `All ${categories.length} Categories`}
          </h2>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={lang === 'hi' ? 'सेवा का नाम खोजें...' : 'Filter category by name...'}
              className="w-full min-h-[44px] pl-9 pr-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {filterText && (
              <button
                type="button"
                onClick={() => setFilterText('')}
                aria-label="Clear filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Group Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {groups.map((grp) => (
            <button
              key={grp}
              type="button"
              onClick={() => setActiveGroup(grp)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                activeGroup === grp
                  ? 'bg-blue-800 text-white border-blue-800'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-blue-500'
              }`}
            >
              {grp === 'ALL' ? 'All Groups' : grp}
            </button>
          ))}
        </div>

        {filteredCategories.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              No matching categories found for &ldquo;{filterText}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => {
                setFilterText('');
                setActiveGroup('ALL');
              }}
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-blue-800 text-white text-xs font-semibold"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredCategories.map((cat) => {
              const svcCount = serviceCountByCategory.get(cat.id) || 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onSelectCategory(cat)}
                  className="group bir-press bir-card-hover text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between gap-3 hover:border-blue-600 hover:shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0">
                      <img
                        src={cat.image_url || '/src/assets/images/brand_hero_marketplace_1795840803226.jpg'}
                        alt={cat.name}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400 truncate">
                        {cat.group_name}
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {cat.name}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                        {cat.description}
                      </p>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                        {svcCount > 0 ? `${svcCount} service listing${svcCount > 1 ? 's' : ''}` : 'Available pan-India'}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
