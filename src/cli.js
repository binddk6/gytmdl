#!/usr/bin/env node
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import path from "path";
import fs from "fs";
import { Downloader } from "./downloader.js";
import { logger } from "./customLoggerFormatter.js";

export async function main() {
  const argv = yargs(hideBin(process.argv))
    .scriptName("gytmdl-js")
    .usage("$0 [urls..] [options]")
    .option("output-path", {
      alias: "o",
      type: "string",
      description: "Output directory",
      default: path.resolve("./YouTube Music"),
    })
    .option("temp-path", {
      type: "string",
      description: "Temporary directory",
      default: path.resolve("./temp"),
    })
    .option("itag", {
      alias: "i",
      type: "string",
      default: "140",
      description: "Itag (audio quality)",
    })
    .option("log-level", {
      type: "string",
      default: "INFO",
      choices: ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"],
    })
    .option("overwrite", {
      type: "boolean",
      default: false,
      description: "Overwrite existing files",
    })
    .demandCommand(1, "Provide at least one URL")
    .help()
    .parseSync();

  logger.setLevel(argv["log-level"]);

  const downloader = new Downloader({
    outputPath: argv["output-path"],
    tempPath: argv["temp-path"],
    itag: argv.itag,
  });

  for (const url of argv._) {
    try {
      logger.info(`Processing ${url}`);
      const queue = await downloader.getDownloadQueue(url);
      for (const [index, item] of queue.entries()) {
        const title = item.title ?? item.id;
        logger.info(`Downloading ${title}`);

        // Create basic tags from available data
        const tags = {
          title: item.title || "Unknown Title",
          artist: item.uploader || "Unknown Artist",
          album: item.uploader || "Unknown Album",
          album_artist: item.uploader || "Unknown Artist",
          video_id: item.id,
          url: `https://music.youtube.com/watch?v=${item.id}`,
          media_type: 1,
          track: index + 1,
          track_total: queue.length,
        };

        const finalPath = downloader.getFinalPath(tags);
        const syncedLyricsPath = downloader.getSyncedLyricsPath(finalPath);

        if (!argv.overwrite && fs.existsSync(finalPath)) {
          logger.warning(`${finalPath} exists, skipping`);
          continue;
        }

        // Download and process
        const tempPath = await downloader.download(item.id);
        const remuxed = await downloader.remux(tempPath);

        // Try to get rich metadata from YouTube Music
        let ytmusicSong = null;
        try {
          ytmusicSong = await downloader.getYtMusicSong(item.id);
          if (ytmusicSong) {
            const richTags = await downloader.getTags(
              ytmusicSong,
              index + 1,
              queue.length
            );
            if (richTags) {
              Object.assign(tags, richTags);
              logger.debug("Enhanced with YouTube Music metadata");
            }
          }
        } catch (error) {
          logger.debug("Using basic metadata only:", error.message);
        }

        // Recalculate final path with updated tags
        const finalPathUpdated = downloader.getFinalPath(tags);
        const syncedLyricsPathUpdated =
          downloader.getSyncedLyricsPath(finalPathUpdated);

        // Get cover URL - prefer higher quality thumbnail
        let coverUrl = "";
        if (
          ytmusicSong &&
          ytmusicSong.thumbnails &&
          ytmusicSong.thumbnails.length > 0
        ) {
          coverUrl =
            ytmusicSong.thumbnails[ytmusicSong.thumbnails.length - 1].url;
        } else if (item.thumbnail) {
          coverUrl = item.thumbnail;
        }

        await downloader.applyTags(remuxed, tags, coverUrl);

        // Move to final location
        fs.mkdirSync(path.dirname(finalPathUpdated), { recursive: true });
        fs.renameSync(remuxed, finalPathUpdated);
        logger.info(`Saved to ${finalPathUpdated}`);

        // Save synced lyrics if available
        if (ytmusicSong) {
          try {
            const syncedLyrics = await downloader.getSyncedLyrics(item.id);
            if (syncedLyrics) {
              await downloader.saveSyncedLyrics(
                syncedLyricsPathUpdated,
                syncedLyrics
              );
              logger.debug(`Saved synced lyrics to ${syncedLyricsPathUpdated}`);
            }
          } catch (error) {
            logger.debug("Failed to get synced lyrics:", error);
          }
        }

        // Save regular lyrics if available
        if (tags.lyrics && !ytmusicSong) {
          await downloader.saveSyncedLyrics(
            syncedLyricsPathUpdated,
            tags.lyrics
          );
          logger.debug(`Saved lyrics to ${syncedLyricsPathUpdated}`);
        }

        // Cleanup temp files
        downloader.cleanupTempPath();
      }
    } catch (err) {
      logger.error(`Failed to process ${url}`, err);
    }
  }
}

// If executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
