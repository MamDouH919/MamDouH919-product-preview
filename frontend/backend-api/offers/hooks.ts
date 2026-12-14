import { useQuery } from "@tanstack/react-query";
import { fetchOfferBanners, fetchOffers, fetchPublicOffer, fetchPublicOffers } from "./queries";

export const OFFERS_QUERY_KEY = "offers";
export const PUBLIC_OFFERS_QUERY_KEY = "public-offers";

export const usePublicOffersQuery = (home?: boolean) =>
  useQuery({
    queryKey: [PUBLIC_OFFERS_QUERY_KEY, home ? "home" : "all"],
    queryFn: () => fetchPublicOffers(home),
  });

export const usePublicOfferQuery = (slug: string) =>
  useQuery({
    queryKey: [PUBLIC_OFFERS_QUERY_KEY, "slug", slug],
    queryFn: () => fetchPublicOffer(slug),
    enabled: !!slug,
    retry: false,
  });

export const OFFER_BANNERS_QUERY_KEY = "offer-banners";

/** Every box banner on the home page; each place picks its own. */
export const useOfferBannersQuery = (enabled = true) =>
  useQuery({
    queryKey: [OFFER_BANNERS_QUERY_KEY],
    queryFn: fetchOfferBanners,
    enabled,
  });

export const useOffersQuery = () =>
  useQuery({
    queryKey: [OFFERS_QUERY_KEY],
    queryFn: fetchOffers,
  });
