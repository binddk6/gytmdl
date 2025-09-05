import { execFile, spawn } from "child_process";
import { promisify } from "util";
import path from "path";
import fs from "fs";
import ffmpegPath from "ffmpeg-static";
import axios from "axios";
import YTMusic from "ytmusic-api";
import { parseFile } from "music-metadata";

import {
  PREMIUM_FORMATS,
  IMAGE_FILE_EXTENSION_MAP,
  MP4_TAGS_MAP,
} from "./constants.js";
import { CoverFormat, DownloadMode } from "./enums.js";
import { logger } from "./customLoggerFormatter.js";

const execFileAsync = promisify(execFile);

export class Downloader {
  constructor({
    outputPath = path.resolve("./YouTube Music"),
    tempPath = path.resolve("./temp"),
    cookiesPath = null,
    ffmpegBin = ffmpegPath,
    aria2cPath = "aria2c",
    itag = "140",
    downloadMode = DownloadMode.YTDLP,
    coverSize = 1200,
    coverFormat = CoverFormat.JPG,
    coverQuality = 94,
    templateFolder = "{album_artist}/{album}",
    templateFile = "{track:02d} {title}",
    excludeTags = [],
    truncate = null,
  } = {}) {
    this.outputPath = outputPath;
    this.tempPath = tempPath;
    this.cookiesPath = cookiesPath;
    this.ffmpegBin = ffmpegBin;
    this.aria2cPath = aria2cPath;
    this.itag = itag;
    this.downloadMode = downloadMode;
    this.coverSize = coverSize;
    this.coverFormat = coverFormat;
    this.coverQuality = coverQuality;
    this.templateFolder = templateFolder;
    this.templateFile = templateFile;
    this.excludeTags = excludeTags;
    this.truncate = truncate;
    this.ytmusic = new YTMusic();
  }

  async _getYtDlInfo(url) {
    return new Promise((resolve, reject) => {
      const args = ["--dump-single-json", "--flat-playlist", url];
      if (this.cookiesPath) args.push("--cookies", this.cookiesPath);

      const proc = spawn("yt-dlp", args);
      let stdout = "";
      let stderr = "";

      proc.stdout.on("data", (data) => (stdout += data));
      proc.stderr.on("data", (data) => (stderr += data));

      proc.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(`yt-dlp failed: ${stderr}`));
        } else {
          try {
            resolve(JSON.parse(stdout));
          } catch (e) {
            reject(new Error(`Failed to parse yt-dlp output: ${e.message}`));
          }
        }
      });
    });
  }

  async getDownloadQueue(url) {
    const info = await this._getYtDlInfo(url);
    if (info.entries) return info.entries;
    return [info];
  }

  async download(videoId) {
    const tempFile = path.join(this.tempPath, `${videoId}_temp.m4a`);
    fs.mkdirSync(this.tempPath, { recursive: true });

    return new Promise((resolve, reject) => {
      const args = [
        "--format",
        this.itag,
        "--output",
        tempFile,
        `https://www.youtube.com/watch?v=${videoId}`,
      ];
      if (this.cookiesPath) args.push("--cookies", this.cookiesPath);

      logger.debug(`Running yt-dlp ${args.join(" ")}`);
      const proc = spawn("yt-dlp", args);

      proc.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(`yt-dlp download failed with code ${code}`));
        } else {
          resolve(tempFile);
        }
      });
    });
  }

  async remux(tempFile) {
    const remuxed = tempFile.replace("_temp.m4a", "_remuxed.m4a");
    const args = [
      "-loglevel",
      "error",
      "-i",
      tempFile,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      remuxed,
    ];
    logger.debug(`Running ffmpeg ${args.join(" ")}`);
    await execFileAsync(this.ffmpegBin, args);
    return remuxed;
  }

  async getCoverUrl(thumbnailUrl) {
    const base = thumbnailUrl.split("=")[0];
    if (this.coverFormat === CoverFormat.RAW) return `${base}=d`;
    const suffix = `=w${this.coverSize}-l${this.coverQuality}-${
      this.coverFormat === CoverFormat.JPG ? "rj" : "rp"
    }`;
    return base + suffix;
  }

  async saveCover(coverUrl, destinationPath) {
    const res = await axios.get(coverUrl, { responseType: "arraybuffer" });
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    fs.writeFileSync(destinationPath, res.data);
  }

  getCoverFileExtension(mime) {
    return IMAGE_FILE_EXTENSION_MAP[mime] ?? ".jpg";
  }

  async getYtMusicSong(videoId) {
    try {
      await this.ytmusic.initialize();
      const song = await this.ytmusic.getSong(videoId);
      return song;
    } catch (error) {
      logger.debug(`Failed to get song info for ${videoId}:`, error);
      return null;
    }
  }

  async getYtMusicLyrics(videoId) {
    try {
      await this.ytmusic.initialize();
      const lyrics = await this.ytmusic.getLyrics(videoId);
      return lyrics;
    } catch (error) {
      logger.debug(`Failed to get lyrics for ${videoId}:`, error);
      return null;
    }
  }

  _getArtist(artistList) {
    if (artistList.length === 1) {
      return artistList[0].name;
    }
    const names = artistList.map((a) => a.name);
    return names.slice(0, -1).join(", ") + ` & ${names[names.length - 1]}`;
  }

  async getTags(ytmusicSong, index = 1, total = 1) {
    if (!ytmusicSong) return null;

    const videoId = ytmusicSong.videoId;
    const tags = {
      title: ytmusicSong.name || "Unknown Title",
      artist: ytmusicSong.artist?.name || "Unknown Artist",
      album: ytmusicSong.artist?.name || "Unknown Album",
      album_artist: ytmusicSong.artist?.name || "Unknown Artist",
      url: `https://music.youtube.com/watch?v=${videoId}`,
      media_type: 1,
      track: index,
      track_total: total,
      video_id: videoId,
    };

    // Get lyrics if available
    try {
      const lyricsData = await this.getYtMusicLyrics(videoId);
      if (lyricsData && Array.isArray(lyricsData) && lyricsData.length > 0) {
        tags.lyrics = lyricsData.join("\n");
      }
    } catch (error) {
      logger.debug("Failed to get lyrics:", error);
    }

    return tags;
  }

  async getSyncedLyrics(videoId) {
    if (!videoId) return null;

    try {
      const lyricsData = await this.getYtMusicLyrics(videoId);
      if (lyricsData && Array.isArray(lyricsData) && lyricsData.length > 0) {
        // Since ytmusic-api doesn't provide timestamps, create a simple LRC
        // with each line starting at 0-second intervals
        return (
          lyricsData
            .map((line, index) => {
              const timestamp = this._formatLrcTimestamp(index * 5000); // 5 seconds apart
              return `[${timestamp}]${line}`;
            })
            .join("\n") + "\n"
        );
      }
    } catch (error) {
      logger.debug("Failed to get synced lyrics:", error);
    }
    return null;
  }

  _formatLrcTimestamp(timeMs) {
    const date = new Date(timeMs);
    const minutes = date.getUTCMinutes().toString().padStart(2, "0");
    const seconds = date.getUTCSeconds().toString().padStart(2, "0");
    const centiseconds = Math.floor(date.getUTCMilliseconds() / 10)
      .toString()
      .padStart(2, "0");
    return `${minutes}:${seconds}.${centiseconds}`;
  }

  getSanitizedString(dirtyString, isFolder) {
    let clean = dirtyString.replace(/[\\/:*?"<>|;]/g, "_");

    // Apply default truncation for very long names
    const maxLength = this.truncate || (isFolder ? 100 : 150);

    if (isFolder) {
      if (clean.length > maxLength) clean = clean.substring(0, maxLength);
      if (clean.endsWith(".")) clean = clean.slice(0, -1) + "_";
    } else {
      if (clean.length > maxLength - 4)
        clean = clean.substring(0, maxLength - 4);
    }
    return clean.trim();
  }

  getFinalPath(tags) {
    const folderParts = this.templateFolder
      .split("/")
      .map((part) =>
        this.getSanitizedString(this._formatTemplate(part, tags), true)
      );
    const fileParts = this.templateFile.split("/");
    const filePartsFormatted = fileParts
      .slice(0, -1)
      .map((part) =>
        this.getSanitizedString(this._formatTemplate(part, tags), true)
      );
    const fileName =
      this.getSanitizedString(
        this._formatTemplate(fileParts[fileParts.length - 1], tags),
        false
      ) + ".m4a";

    return path.join(
      this.outputPath,
      ...folderParts,
      ...filePartsFormatted,
      fileName
    );
  }

  _formatTemplate(template, tags) {
    return template.replace(/{(\w+)(?::(\d+)d)?}/g, (match, key, padding) => {
      const value = tags[key];
      if (value === undefined) return match;
      if (padding && typeof value === "number") {
        return value.toString().padStart(parseInt(padding), "0");
      }
      return value.toString();
    });
  }

  async applyTags(filePath, tags, coverUrl) {
    const tagsToApply = Object.keys(tags).filter(
      (tag) => !this.excludeTags.includes(tag)
    );

    // Build ffmpeg metadata arguments
    const metadataArgs = [];
    let coverPath = null;

    for (const tagName of tagsToApply) {
      const value = tags[tagName];
      if (value === undefined || value === null) continue;

      switch (tagName) {
        case "title":
          metadataArgs.push("-metadata", `title=${value}`);
          break;
        case "artist":
          metadataArgs.push("-metadata", `artist=${value}`);
          break;
        case "album":
          metadataArgs.push("-metadata", `album=${value}`);
          break;
        case "album_artist":
          metadataArgs.push("-metadata", `album_artist=${value}`);
          break;
        case "date":
          metadataArgs.push("-metadata", `date=${value}`);
          break;
        case "track":
          if (tags.track_total) {
            metadataArgs.push(
              "-metadata",
              `track=${value}/${tags.track_total}`
            );
          } else {
            metadataArgs.push("-metadata", `track=${value}`);
          }
          break;
      }
    }

    // Download cover art if available
    if (coverUrl && !this.excludeTags.includes("cover")) {
      try {
        const coverData = await this.getUrlResponseBytes(coverUrl);
        coverPath = filePath.replace(".m4a", "_cover.jpg");
        fs.writeFileSync(coverPath, coverData);
      } catch (error) {
        logger.debug("Failed to download cover art:", error);
      }
    }

    const outputPath = filePath.replace(".m4a", "_tagged.m4a");
    const args = ["-i", filePath];

    // Add cover art as second input if available
    if (coverPath && fs.existsSync(coverPath)) {
      args.push("-i", coverPath);
      args.push("-map", "0:a", "-map", "1"); // Map audio from first input, image from second
      args.push("-c:a", "copy"); // Copy audio without re-encoding
      args.push("-c:v", "copy"); // Copy image without re-encoding to avoid dimension issues
      args.push("-disposition:v", "attached_pic"); // Mark image as cover
    } else {
      args.push("-c", "copy");
    }

    // Add metadata
    args.push(...metadataArgs);
    args.push("-y", outputPath); // overwrite

    try {
      await execFileAsync(this.ffmpegBin, args);
      // Replace original with tagged version
      fs.renameSync(outputPath, filePath);
      logger.debug(`Applied tags and cover art to ${filePath}`);
    } catch (error) {
      logger.error("Failed to apply tags:", error);
      // Clean up temp files if they exist
      if (fs.existsSync(outputPath)) {
        fs.unlinkSync(outputPath);
      }
    } finally {
      // Clean up cover file
      if (coverPath && fs.existsSync(coverPath)) {
        fs.unlinkSync(coverPath);
      }
    }
  }

  async getUrlResponseBytes(url) {
    const response = await axios.get(url, { responseType: "arraybuffer" });
    return Buffer.from(response.data);
  }

  getSyncedLyricsPath(finalPath) {
    return finalPath.replace(/\.m4a$/, ".lrc");
  }

  async saveSyncedLyrics(syncedLyricsPath, syncedLyrics) {
    if (syncedLyrics) {
      fs.mkdirSync(path.dirname(syncedLyricsPath), { recursive: true });
      fs.writeFileSync(syncedLyricsPath, syncedLyrics, "utf8");
    }
  }

  cleanupTempPath() {
    if (fs.existsSync(this.tempPath)) {
      fs.rmSync(this.tempPath, { recursive: true, force: true });
    }
  }
}
