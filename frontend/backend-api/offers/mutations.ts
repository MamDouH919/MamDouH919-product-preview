import api from "@/lib/api";
import { Offer, OfferBannerPayload, OfferPayload } from "./types";

export const createOffer = async (data: OfferPayload): Promise<Offer> => {
  const response = await api.post("/offers", data);
  return response.data;
};

export const updateOffer = async ({ id, data }: { id: string; data: Partial<OfferPayload> }): Promise<Offer> => {
  const response = await api.patch(`/offers/${id}`, data);
  return response.data;
};

export const uploadOfferImage = async ({ id, file }: { id: string; file: File }): Promise<Offer> => {
  const form = new FormData();
  form.append("image", file);
  const response = await api.post(`/offers/${id}/image`, form, { headers: { "Content-Type": "multipart/form-data" } });
  return response.data;
};

export const saveOfferBanner = async ({ id, data }: { id: string; data: OfferBannerPayload }): Promise<Offer> => {
  const response = await api.put(`/offers/${id}/banner`, data);
  return response.data;
};

/** With a file, the banner's own picture; with null, back to the box's. */
export const setOfferBannerImage = async ({ id, file }: { id: string; file: File | null }): Promise<Offer> => {
  const form = new FormData();
  if (file) form.append("image", file);
  const response = await api.post(`/offers/${id}/banner/image`, form, { headers: { "Content-Type": "multipart/form-data" } });
  return response.data;
};

export const deleteOffer = async (id: string): Promise<Offer> => {
  const response = await api.delete(`/offers/${id}`);
  return response.data;
};
