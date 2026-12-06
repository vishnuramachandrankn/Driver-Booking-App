export type Role = 'customer' | 'driver' | 'admin';
export type Transmission = 'manual' | 'automatic';
export type DriverSkill = Transmission | 'both';
export type DriverStatus = 'pending' | 'approved' | 'suspended';

export const BOOKING_STATUSES = [
  'searching',
  'assigned',
  'arrived',
  'in_progress',
  'completed',
  'cancelled',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const ACTIVE_STATUSES: BookingStatus[] = ['searching', 'assigned', 'arrived', 'in_progress'];

export const STATUS_LABEL: Record<BookingStatus, string> = {
  searching: 'Finding a driver',
  assigned: 'Driver on the way',
  arrived: 'Driver has arrived',
  in_progress: 'Trip in progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** 'collected' = paid, in cash or online. */
export type PaymentStatus = 'pending' | 'collected';
export type PaymentMethod = 'cash' | 'online';

export interface PricingConfig {
  /** Fare for the first `baseHours`. */
  baseFare: number;
  baseHours: number;
  /** Charged per started 30 minutes beyond `baseHours`. */
  extraPer30Min: number;
  /** Flat amount if any part of the trip falls in night hours. */
  nightSurcharge: number;
  nightStartHour: number;
  nightEndHour: number;
  /** Platform's share of the fare, in percent. */
  commissionPct: number;
}

export interface FareBreakdown {
  billedMinutes: number;
  baseFare: number;
  extraBlocks: number;
  extraAmount: number;
  nightSurcharge: number;
  total: number;
  commission: number;
  driverEarning: number;
}

export interface Vehicle {
  id: number;
  makeModel: string;
  regNo: string;
  transmission: Transmission;
}

export interface PersonSummary {
  id: number;
  name: string | null;
  phone: string | null;
  rating?: number | null;
}

export interface Booking {
  id: number;
  status: BookingStatus;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  bookedHours: number;
  requestedAt: string;
  assignedAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: Role | null;
  cancelReason: string | null;
  fareEstimate: number;
  fare: FareBreakdown | null;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  needsManual: boolean;
  vehicle: Vehicle;
  customer: PersonSummary;
  driver: PersonSummary | null;
  /** Start-trip OTP: only sent to the customer (and admins). */
  startOtp?: string;
  rating?: number | null;
  /** Distance from the viewing driver, when relevant. */
  distanceKm?: number;
}

export interface Driver {
  id: number;
  phone: string | null;
  email: string | null;
  name: string | null;
  licenseNo: string | null;
  skill: DriverSkill;
  status: DriverStatus;
  isOnline: boolean;
  lat: number | null;
  lng: number | null;
  locationUpdatedAt: string | null;
  rating: number | null;
  createdAt: string;
}

export interface Customer {
  id: number;
  phone: string | null;
  email: string | null;
  name: string | null;
}
