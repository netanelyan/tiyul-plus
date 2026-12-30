import HomeHero from '@/components/HomeHero';
import MyTripCard from '@/components/MyTripCard';
import QuickServices from '@/components/QuickServices';
import Flagships from '@/components/home/Flagships';
import PopularCountries from '@/components/home/PopularCountries';
import SharedTripFeature from '@/components/home/SharedTripFeature';
import CtaBand from '@/components/home/CtaBand';
import Collections from '@/components/home/Collections';
import HowItWorks from '@/components/home/HowItWorks';
import PhotoCredits from '@/components/PhotoCredits';
import {
  HERO_PHOTO,
  flagshipCards,
  homeCollections,
  popularCountries,
  samplePreview,
  sharedTripPhoto,
} from '@/lib/server/homeSections';
import { homePhoto } from '@/lib/server/homePhotos';
import { creditsFor } from '@/lib/server/photoCredit';
import JsonLd from '@/components/seo/JsonLd';
import { organizationLd, webSiteLd } from '@/lib/seo/jsonLd';

/**
 * The homepage.
 *
 * Until 2026-09-18 this was three sections - hero, one band of eight random
 * destination cards, four service cards - and then the footer, about 1,000px
 * of content on a page whose only job is to make somebody want to plan a trip.
 * Netanel's word for it was "thin". The reference he gave was his own
 * storefront: a page that keeps giving something new on every scroll,
 * alternating dark and light, grids and feature blocks, with a number on
 * every tile and a "see all" at the end of every section.
 *
 * This is that structure, built from content that already existed and was
 * simply not on the homepage: the flagship cities with their real counts, the
 * shared-trip feature, the countries with their counts, the twelve collection
 * hubs (which had no inbound link from here at all), and a how-it-works.
 * Every number on the page is counted from the catalog on the server
 * (`lib/server/homeSections.ts`); nothing is typed by hand.
 *
 * Every section has its own shape since 2026-12-30: a photograph, a spread, a mosaic
 * of cities, a plain list of countries, four tall trip types. They were all the same
 * grid of rounded cards before. No photo appears twice on the page (tested).
 */
export default function Home() {
  const flagships = flagshipCards();
  const countryTiles = popularCountries();
  const hubs = homeCollections();
  const preview = samplePreview();
  const featurePhoto = sharedTripPhoto();

  return (
    <div>
      {/*
        Who we are and what this site is, once, on the one page that should
        carry it. Both nodes are @id-addressable so every other page's markup
        can point at them instead of restating the brand.
      */}
      <JsonLd data={[organizationLd(), webSiteLd()]} />

      <HomeHero
        preview={
          preview && {
            ...preview,
            photo: { ...preview.photo, url: homePhoto(preview.photo.url) ?? preview.photo.url },
          }
        }
      />

      <Flagships cards={flagships.map((f) => ({ ...f, photo: homePhoto(f.photo) }))} />

      <PopularCountries tiles={countryTiles} />

      <SharedTripFeature photo={homePhoto(featurePhoto)} />

      <CtaBand />

      <Collections tiles={hubs.map((h) => ({ ...h, photo: homePhoto(h.photo) }))} />

      <QuickServices />

      <HowItWorks />

      {/* The most recently touched trip, when one exists - a quiet last row */}
      <section className="mx-auto max-w-3xl pb-6">
        <MyTripCard />
      </section>

      {/* Attribution is a licence requirement: most catalog photos are CC BY / CC BY-SA. */}
      <PhotoCredits
        credits={creditsFor([
          HERO_PHOTO,
          preview?.photo.url,
          ...flagships.map((f) => f.photo),
          featurePhoto,
          ...hubs.map((h) => h.photo),
        ])}
      />
    </div>
  );
}
