import { Crop, Folder, Image as ImageIcon, Link2, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import type {
  ImageCropConfig,
  MediaImageRecord,
  VideoLessonRecord,
  VideoPlaylistRecord,
} from '../../../shared/types/video.ts';
import {
  assignAdminMediaImage,
  cropAdminMediaImage,
  deleteAdminMediaImage,
  formatBytesCompact,
  registerAdminMediaImage,
  uploadMediaBinaryWithTelemetry,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';

interface MediaImageLibraryProps {
  token: string;
  images: MediaImageRecord[];
  videos: VideoLessonRecord[];
  playlists: VideoPlaylistRecord[];
  onRefresh: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function MediaImageLibrary({
  token,
  images,
  videos,
  playlists,
  onRefresh,
  onFeedback,
}: MediaImageLibraryProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [folder, setFolder] = useState<'all' | MediaImageRecord['folder']>('all');
  const [uploadFolder, setUploadFolder] = useState<MediaImageRecord['folder']>('thumbnails');
  const [uploading, setUploading] = useState(false);

  const [cropImage, setCropImage] = useState<MediaImageRecord | null>(null);
  const [cropCfg, setCropCfg] = useState<ImageCropConfig>({
    xPercent: 0,
    yPercent: 0,
    widthPercent: 100,
    heightPercent: 100,
    aspectRatio: '16:9',
    zoom: 1,
  });

  const [assignImageId, setAssignImageId] = useState<string | null>(null);
  const [assignTargetType, setAssignTargetType] = useState<'video' | 'playlist'>('video');
  const [assignTargetId, setAssignTargetId] = useState('');

  const handleMultiImageUpload = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    setUploading(true);
    let okCount = 0;
    try {
      for (const file of files) {
        const uploaded = await uploadMediaBinaryWithTelemetry({
          token,
          kind: 'image',
          file,
        });
        const storageUrl =
          uploaded.cloudinarySecureUrl || `/api/files/${encodeURIComponent(uploaded.assetId)}`;
        await registerAdminMediaImage(token, {
          assetId: uploaded.assetId,
          name: file.name.replace(/\.[^/.]+$/, ''),
          fileName: uploaded.fileName || file.name,
          fileType: file.type || 'image/jpeg',
          folder: uploadFolder,
          altText: file.name.replace(/\.[^/.]+$/, ''),
          tags: [uploadFolder],
          storageProvider: uploaded.storageProvider === 'cloudinary' ? 'cloudinary' : 'firestore_chunked',
          storageUrl,
          cloudinaryPublicId: uploaded.cloudinaryPublicId,
          width: 1280,
          height: 720,
          byteSize: file.size,
        });
        okCount += 1;
      }
      onFeedback(`Uploaded ${okCount} image asset(s) to ${uploadFolder}.`);
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Image upload failed.', true);
    } finally {
      setUploading(false);
    }
  };

  const openCropModal = (img: MediaImageRecord) => {
    setCropImage(img);
    setCropCfg(
      img.cropConfig ?? {
        xPercent: 0,
        yPercent: 0,
        widthPercent: 100,
        heightPercent: 100,
        aspectRatio: '16:9',
        zoom: 1,
      }
    );
  };

  const saveCrop = async () => {
    if (!cropImage) return;
    try {
      await cropAdminMediaImage(token, cropImage.id, cropCfg);
      onFeedback('Non-destructive crop configuration saved cleanly.');
      setCropImage(null);
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save crop.', true);
    }
  };

  const handleAssign = async () => {
    if (!assignImageId || !assignTargetId) return;
    try {
      await assignAdminMediaImage(token, assignImageId, assignTargetType, assignTargetId);
      onFeedback(`Thumbnail assigned to ${assignTargetType}.`);
      setAssignImageId(null);
      setAssignTargetId('');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Assignment failed.', true);
    }
  };

  const filtered = folder === 'all' ? images : images.filter((i) => i.folder === folder);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'thumbnails', 'playlists', 'banners', 'subject_icons'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFolder(f)}
              className={`min-h-9 px-3 rounded-lg text-xs font-semibold capitalize whitespace-nowrap ${
                folder === f
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Folder className="w-3.5 h-3.5 inline mr-1" />
              {f.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={uploadFolder}
            onChange={(e) => setUploadFolder(e.target.value as MediaImageRecord['folder'])}
            className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
          >
            <option value="thumbnails">Upload to: Thumbnails</option>
            <option value="playlists">Upload to: Playlists</option>
            <option value="banners">Upload to: Banners</option>
            <option value="subject_icons">Upload to: Subject Icons</option>
          </select>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleMultiImageUpload(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <Button
            variant="primary"
            size="sm"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            <Upload className="w-3.5 h-3.5 mr-1.5" />
            {uploading ? 'Uploading...' : 'Upload Images'}
          </Button>
        </div>
      </div>

      {/* Crop Modal Panel */}
      {cropImage && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Non-Destructive Crop & Resize — {cropImage.name}
            </h4>
            <Button variant="ghost" size="sm" onClick={() => setCropImage(null)}>
              Close
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div className="relative rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
              <img
                src={cropImage.storageUrl}
                alt={cropImage.altText || cropImage.name}
                className="w-full max-h-64 object-contain opacity-60"
              />
              <div
                className="absolute border-2 border-blue-400 bg-blue-500/10 pointer-events-none"
                style={{
                  left: `${cropCfg.xPercent}%`,
                  top: `${cropCfg.yPercent}%`,
                  width: `${Math.min(100 - cropCfg.xPercent, cropCfg.widthPercent)}%`,
                  height: `${Math.min(100 - cropCfg.yPercent, cropCfg.heightPercent)}%`,
                }}
              />
            </div>
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Aspect Ratio</span>
                <select
                  value={cropCfg.aspectRatio}
                  onChange={(e) =>
                    setCropCfg((p) => ({
                      ...p,
                      aspectRatio: e.target.value as ImageCropConfig['aspectRatio'],
                    }))
                  }
                  className="mt-1 w-full min-h-9 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="16:9">16:9 (Video Thumbnail Standard)</option>
                  <option value="4:3">4:3 (Card Cover)</option>
                  <option value="1:1">1:1 (Square Icon)</option>
                  <option value="free">Freeform</option>
                </select>
              </label>

              {(
                [
                  ['xPercent', 'Offset X (%)', 0, 80],
                  ['yPercent', 'Offset Y (%)', 0, 80],
                  ['widthPercent', 'Width (%)', 10, 100],
                  ['heightPercent', 'Height (%)', 10, 100],
                ] as const
              ).map(([key, label, min, max]) => (
                <label key={key} className="block">
                  <div className="flex justify-between font-medium text-slate-700 dark:text-slate-300">
                    <span>{label}</span>
                    <span className="tabular-nums">{cropCfg[key]}%</span>
                  </div>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={cropCfg[key]}
                    onChange={(e) =>
                      setCropCfg((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                    }
                    className="w-full"
                  />
                </label>
              ))}

              <p className="text-[11px] text-slate-500">
                Original image asset remains untouched; transformed preview URL is used cleanly across assigned thumbnails.
              </p>
              <Button variant="primary" size="sm" onClick={() => void saveCrop()}>
                <Crop className="w-3.5 h-3.5 mr-1.5" />
                Save Non-Destructive Crop
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Target Inline Modal */}
      {assignImageId && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Assign To
            </span>
            <select
              value={assignTargetType}
              onChange={(e) => {
                setAssignTargetType(e.target.value as 'video' | 'playlist');
                setAssignTargetId('');
              }}
              className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="video">Video Lesson Thumbnail</option>
              <option value="playlist">Playlist Cover</option>
            </select>
          </label>
          <label className="block min-w-[220px] flex-1">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Select {assignTargetType === 'video' ? 'Video' : 'Playlist'}
            </span>
            <select
              value={assignTargetId}
              onChange={(e) => setAssignTargetId(e.target.value)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">Choose target...</option>
              {(assignTargetType === 'video' ? videos : playlists).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <Button variant="primary" size="sm" onClick={() => void handleAssign()} disabled={!assignTargetId}>
            Assign Thumbnail
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setAssignImageId(null)}>
            Cancel
          </Button>
        </div>
      )}

      {/* Image Asset Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <ImageIcon className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            No media images in this folder
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Upload lesson thumbnails, course banners, or subject icons to manage and assign them here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((img) => (
            <div
              key={img.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
            >
              <div className="aspect-video bg-slate-100 dark:bg-slate-800 relative">
                <img
                  src={img.croppedPreviewUrl || img.storageUrl}
                  alt={img.altText || img.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {img.name}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                    {img.folder} · {formatBytesCompact(img.byteSize)} · Used in{' '}
                    {img.usageVideoIds.length + img.usagePlaylistIds.length} item(s)
                  </p>
                </div>
                <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Button variant="secondary" size="sm" onClick={() => openCropModal(img)}>
                    <Crop className="w-3.5 h-3.5 mr-1" />
                    Crop
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setAssignImageId(img.id)}>
                    <Link2 className="w-3.5 h-3.5 mr-1" />
                    Assign
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void deleteAdminMediaImage(token, img.id).then(onRefresh)}
                    aria-label="Delete image"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-600" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
