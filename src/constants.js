export const EXCLUDED_CONFIG_FILE_PARAMS = [
  "urls",
  "configPath",
  "readUrlsAsTxt",
  "noConfigFile",
  "version",
  "help",
];

export const MP4_TAGS_MAP = {
  album: "\u00a9alb",
  album_artist: "aART",
  artist: "\u00a9ART",
  date: "\u00a9day",
  lyrics: "\u00a9lyr",
  media_type: "stik",
  rating: "rtng",
  title: "\u00a9nam",
  url: "\u00a9url",
};

export const X_NOT_FOUND_STRING = (x, path) => `${x} not found at "${path}"`;

export const IMAGE_FILE_EXTENSION_MAP = {
  jpeg: ".jpg",
  tiff: ".tif",
};

export const PREMIUM_FORMATS = ["141", "774"];
