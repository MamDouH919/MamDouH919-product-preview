import api from "@/lib/api";
import customerApi from "@/lib/customerApi";
import { Offer, PublicOffer, PublicOfferBanner, PublicOfferDetail } from "./types";

export const fetchPublicOffers = async (home?: boolean): Promise<PublicOffer[]> => {
  const response = await customerApi.get("/offers/public", { params: home ? { home: "true" } : undefined });
  return response.data;
};

export const fetchPublicOffer = async (slug: string): Promise<PublicOfferDetail> => {
  const response = await customerApi.get(`/offers/public/${encodeURIComponent(slug)}`);
  return response.data;
};

export const fetchOfferBanners = async (): Promise<PublicOfferBanner[]> => {
  const response = await customerApi.get("/offers/public/banners");
  return response.data;
};

// ── Admin ─────────────────────────────────────────────────────────────────────

export const fetchOffers = async (): Promise<Offer[]> => {
  const response = await api.get("/offers");
  return response.data;
};
