// Every listing, price and number on the demo site is invented.

export const COUNTRIES = [
  { id: "uk", name: "United Kingdom", cities: ["london", "birmingham", "manchester", "leeds", "bristol", "glasgow", "edinburgh", "nottingham"] },
  { id: "ireland", name: "Ireland", cities: ["dublin", "cork", "galway"] },
  { id: "australia", name: "Australia", cities: ["sydney", "melbourne", "brisbane"] },
  { id: "canada", name: "Canada", cities: ["toronto", "vancouver", "montreal"] },
];

// hue pairs drive the gradient art for each city card
export const CITIES = {
  london: { name: "London", country: "uk", hues: [174, 36] },
  birmingham: { name: "Birmingham", country: "uk", hues: [190, 24] },
  manchester: { name: "Manchester", country: "uk", hues: [160, 12] },
  leeds: { name: "Leeds", country: "uk", hues: [200, 44] },
  bristol: { name: "Bristol", country: "uk", hues: [168, 30] },
  glasgow: { name: "Glasgow", country: "uk", hues: [205, 18] },
  edinburgh: { name: "Edinburgh", country: "uk", hues: [182, 50] },
  nottingham: { name: "Nottingham", country: "uk", hues: [150, 28] },
  dublin: { name: "Dublin", country: "ireland", hues: [140, 40] },
  cork: { name: "Cork", country: "ireland", hues: [176, 20] },
  galway: { name: "Galway", country: "ireland", hues: [196, 34] },
  sydney: { name: "Sydney", country: "australia", hues: [195, 40] },
  melbourne: { name: "Melbourne", country: "australia", hues: [170, 16] },
  brisbane: { name: "Brisbane", country: "australia", hues: [185, 46] },
  toronto: { name: "Toronto", country: "canada", hues: [210, 10] },
  vancouver: { name: "Vancouver", country: "canada", hues: [165, 38] },
  montreal: { name: "Montreal", country: "canada", hues: [188, 26] },
};

export const UNIVERSITIES = {
  london: ["UCL", "King's College London", "Imperial College London"],
  birmingham: ["University of Birmingham", "Aston University", "Birmingham City University"],
  manchester: ["University of Manchester", "Manchester Metropolitan University"],
  leeds: ["University of Leeds", "Leeds Beckett University"],
};

export const ROOM_TYPES = ["En-suite", "Studio", "Twin shared"];

const rooms = (ensuite, studio, twin, cut = 0.12) => [
  { type: "En-suite", price: ensuite, oldPrice: Math.round(ensuite * (1 + cut)) },
  { type: "Studio", price: studio, oldPrice: Math.round(studio * (1 + cut)) },
  { type: "Twin shared", price: twin, oldPrice: Math.round(twin * (1 + cut)) },
];

// distances are in miles from each nearby university
export const PROPERTIES = [
  {
    id: "foundry-yard", name: "Foundry Yard", city: "birmingham", street: "14 Lantern Row, Birmingham",
    rating: 4.6, tags: ["Bills included", "Gym on site", "Quiet floors"], isNew: true,
    availableFrom: "2027-01-03", enquiries: 12, hues: [176, 32],
    distances: { "Aston University": 0.4, "Birmingham City University": 0.9, "University of Birmingham": 2.8 },
    rooms: rooms(142, 189, 104),
  },
  {
    id: "lantern-rooms", name: "The Lantern Rooms", city: "birmingham", street: "3 Copper Lane, Birmingham",
    rating: 4.3, tags: ["Study pods", "24/7 reception"], isNew: false,
    availableFrom: "2026-12-20", enquiries: 7, hues: [192, 20],
    distances: { "Birmingham City University": 0.3, "Aston University": 1.1 },
    rooms: rooms(128, 172, 96),
  },
  {
    id: "canal-quarter", priceDrop: true, name: "Canal Quarter House", city: "birmingham", street: "22 Towpath Walk, Birmingham",
    rating: 4.8, tags: ["Canal views", "Bike store", "Bills included"], isNew: false,
    availableFrom: "2027-02-01", enquiries: 19, hues: [160, 44],
    distances: { "University of Birmingham": 0.7, "Birmingham City University": 2.4 },
    rooms: rooms(155, 214, 118, 0.08),
  },
  {
    id: "thames-reach", priceDrop: true, name: "Thames Reach", city: "london", street: "8 Riverside Steps, London",
    rating: 4.5, tags: ["River views", "Cinema room"], isNew: true,
    availableFrom: "2027-01-10", enquiries: 23, hues: [184, 28],
    distances: { "King's College London": 0.6, "UCL": 2.1, "Imperial College London": 3.4 },
    rooms: rooms(289, 365, 214),
  },
  {
    id: "bloomsbury-court", name: "Bloomsbury Court", city: "london", street: "41 Garden Square, London",
    rating: 4.7, tags: ["Garden courtyard", "Bills included", "Quiet floors"], isNew: false,
    availableFrom: "2026-12-15", enquiries: 31, hues: [168, 40],
    distances: { "UCL": 0.3, "King's College London": 1.4 },
    rooms: rooms(312, 398, 236, 0.1),
  },
  {
    id: "kingsway-lofts", name: "Kingsway Lofts", city: "london", street: "5 Archway Mews, London",
    rating: 4.1, tags: ["Rooftop terrace", "Gym on site"], isNew: false,
    availableFrom: "2027-03-01", enquiries: 9, hues: [204, 14],
    distances: { "Imperial College London": 0.8, "UCL": 3.2 },
    rooms: rooms(268, 341, 199),
  },
  {
    id: "mill-street", name: "Mill Street Studios", city: "manchester", street: "17 Spinners Yard, Manchester",
    rating: 4.4, tags: ["Smart locks", "Bike store"], isNew: true,
    availableFrom: "2027-01-05", enquiries: 14, hues: [156, 18],
    distances: { "University of Manchester": 0.9, "Manchester Metropolitan University": 0.5 },
    rooms: rooms(149, 198, 109),
  },
  {
    id: "oxford-commons", priceDrop: true, name: "Oxford Road Commons", city: "manchester", street: "60 Loom Street, Manchester",
    rating: 4.6, tags: ["Bills included", "Study pods", "24/7 reception"], isNew: false,
    availableFrom: "2026-12-18", enquiries: 21, hues: [178, 36],
    distances: { "University of Manchester": 0.2, "Manchester Metropolitan University": 0.8 },
    rooms: rooms(161, 219, 117, 0.09),
  },
  {
    id: "redbrick-hall", priceDrop: true, name: "Redbrick Hall", city: "manchester", street: "9 Weaver Close, Manchester",
    rating: 3.9, tags: ["Budget friendly", "Common room"], isNew: false,
    availableFrom: "2027-02-15", enquiries: 5, hues: [196, 8],
    distances: { "Manchester Metropolitan University": 1.6, "University of Manchester": 2.2 },
    rooms: rooms(118, 159, 89, 0.15),
  },
  {
    id: "hyde-terrace", name: "Hyde Park Terrace", city: "leeds", street: "12 Linden Row, Leeds",
    rating: 4.5, tags: ["Garden courtyard", "Bills included"], isNew: false,
    availableFrom: "2027-01-08", enquiries: 11, hues: [166, 26],
    distances: { "University of Leeds": 0.5, "Leeds Beckett University": 1.3 },
    rooms: rooms(131, 176, 98),
  },
  {
    id: "woodhouse-rooms", name: "Woodhouse Rooms", city: "leeds", street: "33 Chapel Rise, Leeds",
    rating: 4.2, tags: ["Study pods", "Gym on site", "Quiet floors"], isNew: true,
    availableFrom: "2026-12-28", enquiries: 8, hues: [188, 42],
    distances: { "University of Leeds": 0.3, "Leeds Beckett University": 0.9 },
    rooms: rooms(139, 185, 102, 0.1),
  },
  {
    id: "calls-wharf", priceDrop: true, name: "Calls Wharf", city: "leeds", street: "2 Wharf Steps, Leeds",
    rating: 4.7, tags: ["River views", "Cinema room"], isNew: false,
    availableFrom: "2027-03-10", enquiries: 16, hues: [200, 30],
    distances: { "Leeds Beckett University": 0.6, "University of Leeds": 1.7 },
    rooms: rooms(147, 203, 111),
  },
];

export const fromPrice = property => Math.min(...property.rooms.map(r => r.price));
export const fromOldPrice = property => {
  const cheapest = property.rooms.reduce((a, b) => (b.price < a.price ? b : a));
  return cheapest.oldPrice;
};
export const propertyById = id => PROPERTIES.find(p => p.id === id) || null;
export const propertiesIn = city => PROPERTIES.filter(p => p.city === city);
