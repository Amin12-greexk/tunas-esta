// import semua schema dari folder sanity/schemas/*
import settings from "../schemas/settings";
import navigation from "../schemas/navigation";
import hero from "../schemas/hero";
import produk from "../schemas/produk";
import fasilitas from "../schemas/fasilitas";
import sertifikasi from "../schemas/sertifikasi";
import berita from "../schemas/berita";
import karier from "../schemas/karier";
import galeriAlbum from "../schemas/galeriAlbum";
import galeriFoto from "../schemas/galeriFoto";
import page from "../schemas/page";
import inquiry from "../schemas/inquiry";
import tentang from "../schemas/tentang"; 
import featuresLocalized from "../schemas/features-localized";
import navLink from "../schemas/object/navLink";
import localizedString from "../schemas/object/localizedString";
import localizedBlock from "../schemas/object/localizedBlock";

export const schemaTypes = [
  settings,
  navigation,
  hero,
  produk,
  fasilitas,
  sertifikasi,
  berita,
  karier,
  galeriAlbum,
  galeriFoto,
  page,
  inquiry,
  tentang,
  featuresLocalized,
  navLink,
  localizedString,
  localizedBlock,
];