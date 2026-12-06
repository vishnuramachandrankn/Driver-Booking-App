/** The MVP serves a single city. Everything city-specific lives here. */
export const CITY = {
  id: 'blr',
  name: 'Bangalore',
  center: { lat: 12.9716, lng: 77.5946 },
  /** Pickups further than this from the centre are refused. */
  serviceRadiusKm: 35,
  /** Asia/Kolkata, used for night-surcharge hours. */
  utcOffsetMinutes: 330,
} as const;

/** Well-known areas, so pickup can be chosen without a maps API key. */
export const AREAS: { name: string; lat: number; lng: number }[] = [
  { name: 'MG Road', lat: 12.9756, lng: 77.6066 },
  { name: 'Indiranagar', lat: 12.9719, lng: 77.6412 },
  { name: 'Koramangala', lat: 12.9352, lng: 77.6245 },
  { name: 'HSR Layout', lat: 12.9116, lng: 77.6474 },
  { name: 'Jayanagar', lat: 12.925, lng: 77.5938 },
  { name: 'JP Nagar', lat: 12.9063, lng: 77.5857 },
  { name: 'Whitefield', lat: 12.9698, lng: 77.75 },
  { name: 'Marathahalli', lat: 12.9591, lng: 77.6974 },
  { name: 'Electronic City', lat: 12.8452, lng: 77.6602 },
  { name: 'Hebbal', lat: 13.0358, lng: 77.597 },
  { name: 'Yelahanka', lat: 13.1007, lng: 77.5963 },
  { name: 'Malleshwaram', lat: 13.0035, lng: 77.5709 },
  { name: 'Rajajinagar', lat: 12.9916, lng: 77.5544 },
  { name: 'Bannerghatta Road', lat: 12.8876, lng: 77.5973 },
];

/** Drivers further than this from a pickup don't get the offer. */
export const MATCH_RADIUS_KM = 10;
/** If nobody accepts within this time, the booking is flagged for ops. */
export const OFFER_TIMEOUT_SECONDS = 90;
/** A driver's location older than this counts as unknown. */
export const LOCATION_STALE_MINUTES = 10;
export const MAX_BOOKING_HOURS = 12;
