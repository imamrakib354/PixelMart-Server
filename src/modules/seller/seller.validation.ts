import { text } from "../../lib/query.ts";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_PATTERN = /^\+?[0-9][0-9\s-]{6,18}[0-9]$/;

/** The store details a seller may change later. The store name is not one of them. */
export type StoreDetails = {
  storeDescription: string;
  contactEmail: string;
  contactPhone: string;
  portfolioUrl?: string;
};

// Used by the seller application and by the seller's profile update.
// Returns an error message when something is invalid.
export function readStoreDetails(data: Record<string, unknown>): StoreDetails | string {
  const storeDescription = text(data.storeDescription);
  const contactEmail = text(data.contactEmail);
  const contactPhone = text(data.contactPhone);
  const portfolioUrl = text(data.portfolioUrl);

  if (storeDescription.length < 20 || storeDescription.length > 500) {
    return "Store description must be 20 to 500 characters.";
  }
  if (!EMAIL_PATTERN.test(contactEmail)) {
    return "Enter a valid contact email.";
  }
  if (!PHONE_PATTERN.test(contactPhone)) {
    return "Enter a valid contact phone number.";
  }
  if (portfolioUrl) {
    let protocol = "";
    try {
      protocol = new URL(portfolioUrl).protocol;
    } catch {
      // Invalid URL; handled below.
    }
    if (protocol !== "http:" && protocol !== "https:") {
      return "Portfolio URL must be a valid http or https link.";
    }
  }

  return {
    storeDescription,
    contactEmail,
    contactPhone,
    ...(portfolioUrl ? { portfolioUrl } : {}),
  };
}
