<script lang="ts">
  import "#lib/components/seo/seo-markdown.css";
  import { basePath } from "#lib/utils/base-path.js";
  import {
    DEFAULT_SHARE_OG_IMAGE,
    DEFAULT_SHARE_OG_IMAGE_ALT,
    DEFAULT_SHARE_OG_IMAGE_HEIGHT,
    DEFAULT_SHARE_OG_IMAGE_WIDTH,
    resolveShareOgMetadata,
  } from "schema";
  import SeoHead from "#lib/components/seo/SeoHead.svelte";
  import PublicLabelChip from "#lib/components/labels/PublicLabelChip.svelte";
  import ShareButton from "#lib/components/ShareButton.svelte";
  import ShareArtwork from "./ShareArtwork.svelte";
  import ShareBanner from "./ShareBanner.svelte";
  import { ADVENTURE_COVER_SLUGS } from "#lib/components/seo/generator-adventure-cover.js";
  import RelatedSharesSection from "./RelatedSharesSection.svelte";
  import ShareOwnerControls from "./ShareOwnerControls.svelte";
  import { renderGeneratorMarkdown } from "#lib/components/seo/markdown-renderers.js";
  import { parseGeneratorShareMarkdown } from "#lib/components/seo/generator-copy.js";
  import {
    isAdventureSpoilerSlug,
    isStructuredAdventureMarkdown,
  } from "#lib/components/seo/adventure-module-sections.js";
  import { resolveShareThemeId } from "#lib/components/seo/generator-page-identity.js";
  import { buildAbsoluteUrl } from "#lib/seo/site.js";
  import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
  import { resolveEntitySilhouette } from "@codex/adventure-artwork-engine/silhouettes";
  import {
    generatorShareService,
    type GeneratorShareService,
  } from "#lib/services/sharing/GeneratorShareService.js";

  import {
    trackGeneratorShareClicked,
    trackGeneratorShareGenerateClicked,
    trackGeneratorShareLinkCopied,
    trackGeneratorShareOpened,
    trackGeneratorShareRemixClicked,
    trackGeneratorShareCompleted,
  } from "#lib/services/sharing/generator-share-tracking.js";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  let share = $state<Awaited<ReturnType<GeneratorShareService["get"]>>>(null);
  let loading = $state(true);
  let errorMessage = $state<string | null>(null);
  let revoking = $state(false);
  let revoked = $state(false);
  let updatingVisibility = $state(false);
  let visibilityError = $state<string | null>(null);
  const cleanBase = basePath();

  // One-off seasonal skin for Morgwen, the Unmaking's share page only.
  const winterVillainShareId = "bbeg-generator-morgwen-the-unmaking-d9145a";
  const isWinterVillain = $derived(data.shareId === winterVillainShareId);

  // Adventure shares lead with a wide cover banner (#6092); when none can be
  // shown they fall back to the usual thumbnail.
  let bannerUnavailable = $state(false);
  $effect(() => {
    void data.shareId;
    bannerUnavailable = false;
  });
  const showBanner = $derived(
    Boolean(share && ADVENTURE_COVER_SLUGS.has(share.generatorId)) &&
      !bannerUnavailable,
  );

  const shareUrl = $derived(buildAbsoluteUrl(`/share/${data.shareId}`));
  const seoMeta = $derived(
    share
      ? resolveShareOgMetadata(share)
      : {
          title: "Shared RPG Result | Codex Cryptica",
          description: "A shared RPG result created with Codex Cryptica.",
          image: DEFAULT_SHARE_OG_IMAGE,
          imageAlt: DEFAULT_SHARE_OG_IMAGE_ALT,
          imageWidth: DEFAULT_SHARE_OG_IMAGE_WIDTH,
          imageHeight: DEFAULT_SHARE_OG_IMAGE_HEIGHT,
          publishedTime: undefined,
        },
  );
  const generatorUrl = $derived(
    share
      ? `${cleanBase}${share.metadata.generatorPath}`
      : `${cleanBase}/generators`,
  );
  const parsedShare = $derived(
    share ? parseGeneratorShareMarkdown(share.content) : null,
  );
  const isStructuredAdventureShare = $derived(
    Boolean(
      share &&
      isAdventureSpoilerSlug(share.generatorId) &&
      parsedShare &&
      isStructuredAdventureMarkdown(parsedShare.content),
    ),
  );
  type ShareAdventureModuleComponent =
    (typeof import("./ShareAdventureModule.svelte"))["default"];
  let ShareAdventureModule = $state<ShareAdventureModuleComponent | null>(null);
  let shareModuleError = $state(false);
  let shareModuleRetryCount = $state(0);

  $effect(() => {
    if (!isStructuredAdventureShare) {
      ShareAdventureModule = null;
      shareModuleError = false;
      return;
    }
    void shareModuleRetryCount;
    if (ShareAdventureModule) return;
    let active = true;
    shareModuleError = false;
    void import("./ShareAdventureModule.svelte")
      .then((mod) => {
        if (active) ShareAdventureModule = mod.default;
      })
      .catch(() => {
        if (active) shareModuleError = true;
      });
    return () => {
      active = false;
    };
  });
  const resolvedThemeId = $derived(resolveShareThemeId(share?.metadata.theme));
  const silhouette = $derived(
    share
      ? resolveEntitySilhouette(
          {
            silhouette: share.metadata.silhouette,
            type: share.generatorId,
            title: share.title,
            labels: share.metadata.labels,
            content: share.content,
          },
          resolvedThemeId ? { worldTheme: resolvedThemeId } : undefined,
        )
      : null,
  );
  const displayContent = $derived(
    parsedShare
      ? [
          parsedShare.summary ? `*${parsedShare.summary}*` : "",
          parsedShare.content,
        ]
          .filter(Boolean)
          .join("\n\n")
      : "",
  );

  $effect(() => {
    const shareId = data.shareId;
    let active = true;
    loading = true;
    errorMessage = null;
    visibilityError = null;
    revoked = false;
    share = null;
    void generatorShareService
      .get(shareId)
      .then((result) => {
        if (!active) return;
        share = result;
        if (result) {
          trackGeneratorShareOpened({
            generatorType: result.generatorId,
            source: "current_output",
            shareId: result.shareId,
          });
        } else {
          errorMessage = "This shared result is no longer available.";
        }
      })
      .catch(() => {
        if (active) errorMessage = "This shared result could not be loaded.";
      })
      .finally(() => {
        if (active) loading = false;
      });
    return () => {
      active = false;
    };
  });

  // Apply the shared result's theme to the public browsing context; the
  // marketing layout owns the DOM preview and cleanup across routes.
  $effect(() => {
    if (resolvedThemeId) {
      publicThemeStore.setTheme(resolvedThemeId);
    }
  });

  async function revokeShare() {
    if (!share || revoking || updatingVisibility) return;
    revoking = true;
    try {
      await generatorShareService.revoke(share.shareId);
      revoked = true;
      share = null;
    } catch {
      errorMessage = "This share could not be revoked from this device.";
    } finally {
      revoking = false;
    }
  }

  async function toggleShareVisibility() {
    if (!share || updatingVisibility || revoking) return;
    const targetId = share.shareId;
    const nextIsPublic = !share.isPublic;
    updatingVisibility = true;
    visibilityError = null;
    try {
      const updated = await generatorShareService.updateVisibility(
        targetId,
        nextIsPublic,
      );
      if (share && share.shareId === targetId) {
        share = {
          ...share,
          isPublic: updated.isPublic,
          moderationStatus: updated.moderationStatus,
        };
      }
    } catch (cause) {
      visibilityError =
        cause instanceof Error && cause.message
          ? cause.message
          : "Could not update share visibility.";
    } finally {
      updatingVisibility = false;
    }
  }
  const mainClass = $derived(
    `min-h-screen bg-theme-bg px-4 py-12 text-theme-text sm:px-6 sm:py-20 ${
      isWinterVillain ? "winter-villain-share" : ""
    }`,
  );
  const mainBgImage = $derived(
    isWinterVillain ? undefined : "var(--bg-texture-overlay)",
  );
  const shareLabels = $derived(share?.metadata.labels ?? []);
  const adventureGateStatus = $derived(
    !isStructuredAdventureShare
      ? null
      : ShareAdventureModule && share && parsedShare
        ? ("ready" as const)
        : shareModuleError
          ? ("error" as const)
          : ("loading" as const),
  );
</script>

<SeoHead
  title={seoMeta.title}
  description={seoMeta.description}
  canonicalUrl={shareUrl}
  image={seoMeta.image}
  imageAlt={seoMeta.imageAlt}
  imageWidth={seoMeta.imageWidth}
  imageHeight={seoMeta.imageHeight}
  robots="noindex, follow"
  type="article"
  publishedTime={seoMeta.publishedTime}
  jsonLd={[]}
/>

<main class={mainClass} style:background-image={mainBgImage}>
  {#if isWinterVillain}
    <div class="winter-snow" aria-hidden="true"></div>
  {/if}
  <article class="relative mx-auto max-w-3xl">
    <nav aria-label="Breadcrumb" class="mb-8">
      <a
        href="{cleanBase}/generators"
        class="inline-flex items-center gap-2 font-mono text-xs text-theme-muted transition-colors hover:text-theme-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
      >
        <span class="icon-[lucide--arrow-left] h-3.5 w-3.5" aria-hidden="true"
        ></span>
        Create your own
      </a>
    </nav>

    {#if loading}
      <div
        role="status"
        aria-live="polite"
        class="py-20 text-center text-theme-muted"
      >
        Loading shared result…
      </div>
    {:else if revoked}
      <section
        class="rounded-2xl border border-theme-border bg-theme-surface p-8 text-center shadow-sm"
      >
        <h1 class="font-header text-3xl font-bold text-theme-text">
          Share revoked
        </h1>
        <p class="mt-3 text-theme-muted">This result is no longer public.</p>
      </section>
    {:else if share}
      <header class="mb-10">
        <ShareBanner
          active={showBanner}
          illustrationId={share.metadata.illustrationId}
          theme={resolvedThemeId ?? "workspace"}
          title={share.title}
          onunavailable={() => (bannerUnavailable = true)}
        />
        {#if isWinterVillain}
          <p class="winter-villain-badge">
            <span class="icon-[lucide--snowflake] h-4 w-4" aria-hidden="true"
            ></span>
            Winter villain · Naughty-list edition
          </p>
        {/if}
        <div class="flex items-start gap-5">
          <ShareArtwork
            {share}
            portraitAlt={seoMeta.imageAlt}
            {silhouette}
            hidden={showBanner}
          />
          <div class="min-w-0 flex-1">
            <p
              class="mb-3 font-mono text-xs uppercase tracking-[0.18em] text-theme-primary"
            >
              Shared {share.generatorId.replaceAll("-", " ")}
            </p>
            <h1
              class="font-header text-3xl font-bold tracking-tight text-theme-text sm:text-5xl"
            >
              {share.title}
            </h1>
          </div>
        </div>
        {#if share.metadata.theme}
          <p class="mt-3 text-sm text-theme-muted">
            Theme: {share.metadata.theme}
          </p>
        {/if}
        <div class="mt-4 flex flex-wrap gap-2">
          {#each shareLabels as label (label)}
            <PublicLabelChip {label} />
          {/each}
        </div>
      </header>

      <section
        class="seo-md rounded-2xl border border-theme-border bg-theme-surface p-6 text-lg leading-relaxed shadow-md sm:p-10 {isStructuredAdventureShare
          ? 'max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0 max-sm:px-4'
          : ''}"
        aria-label="Shared generated result"
      >
        {#if adventureGateStatus === "ready"}
          {@const AdventureView = ShareAdventureModule!}
          <AdventureView
            shareId={share!.shareId}
            title={share!.title}
            theme={share!.metadata.theme}
            summary={parsedShare!.summary}
            content={parsedShare!.content}
            labels={share!.metadata.labels}
            adventureTopology={share!.metadata.adventureTopology}
          />
        {:else if adventureGateStatus === "error"}
          <div
            role="alert"
            class="rounded-xl border border-theme-danger/40 bg-theme-danger/10 p-4 text-sm text-theme-text"
            data-testid="share-adventure-module-error"
          >
            <p>The spoiler-shielded adventure view could not be loaded.</p>
            <button
              type="button"
              onclick={() => (shareModuleRetryCount += 1)}
              class="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-theme-text/75 bg-theme-surface px-3 py-1.5 font-header text-xs font-bold uppercase tracking-wider text-theme-text hover:bg-theme-primary/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-text"
            >
              Retry
            </button>
          </div>
        {:else if adventureGateStatus === "loading"}
          <p role="status" aria-live="polite" class="text-sm text-theme-text">
            Loading adventure view…
          </p>
        {:else}
          {@html renderGeneratorMarkdown(displayContent)}
        {/if}
      </section>

      <footer
        class="mt-8 flex flex-col gap-4 rounded-2xl border border-theme-border/70 bg-theme-surface/50 p-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p class="font-header text-lg font-bold text-theme-text">
            Want to make your own?
          </p>
          <p class="mt-1 text-sm text-theme-muted">
            Create a fresh result or remix this one in Codex Cryptica.
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <a
            href={`${generatorUrl}?remix=${encodeURIComponent(share.shareId)}`}
            onclick={() =>
              trackGeneratorShareRemixClicked({
                generatorType: share!.generatorId,
                source: "current_output",
                shareId: share!.shareId,
              })}
            class="inline-flex items-center gap-2 rounded-lg bg-theme-primary px-4 py-2.5 font-header text-xs font-bold uppercase tracking-wider text-theme-bg transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
          >
            Remix this
          </a>
          <a
            href={`${cleanBase}${share.metadata.generatorPath}`}
            onclick={() =>
              trackGeneratorShareGenerateClicked({
                generatorType: share!.generatorId,
                source: "current_output",
                shareId: share!.shareId,
              })}
            class="inline-flex items-center gap-2 rounded-lg border border-theme-primary/40 bg-theme-surface px-4 py-2.5 font-header text-xs font-bold uppercase tracking-wider text-theme-primary transition hover:bg-theme-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent"
          >
            Generate your own
          </a>
          <ShareButton
            url={shareUrl}
            title={share.title}
            text={share.metadata.description}
            subjectLabel="this result"
            onShareClicked={() =>
              trackGeneratorShareClicked({
                generatorType: share!.generatorId,
                source: "shared_page",
              })}
            onShareCompleted={() =>
              trackGeneratorShareCompleted({
                generatorType: share!.generatorId,
                source: "shared_page",
              })}
            onLinkCopied={() =>
              trackGeneratorShareLinkCopied({
                generatorType: share!.generatorId,
                source: "shared_page",
              })}
          />
        </div>
      </footer>

      <RelatedSharesSection
        shareId={share.shareId}
        generatorId={share.generatorId}
      />

      {#if generatorShareService.hasManagementToken(share.shareId)}
        <ShareOwnerControls
          {share}
          {revoking}
          {updatingVisibility}
          {visibilityError}
          onToggleVisibility={toggleShareVisibility}
          onRevoke={revokeShare}
        />
      {/if}
    {:else}
      <section
        class="rounded-2xl border border-theme-border bg-theme-surface p-8 text-center shadow-sm"
      >
        <h1 class="font-header text-3xl font-bold text-theme-text">
          Shared result unavailable
        </h1>
        <p class="mt-3 text-theme-muted">
          {errorMessage ?? "This link may be incorrect or expired."}
        </p>
      </section>
    {/if}

    {#if errorMessage && share}
      <p class="mt-4 text-sm text-theme-danger" role="alert">{errorMessage}</p>
    {/if}

    <p
      class="mt-10 text-center font-mono text-xs uppercase tracking-widest text-theme-muted/70"
    >
      Created with Codex Cryptica · Your campaign, your canon
    </p>
  </article>
</main>

<style>
  /* Links inside shared content (e.g. to related shared NPCs) inherit the
     body colour by default, so they read as plain text. */
  .seo-md :global(a) {
    color: var(--color-theme-text);
    font-weight: 600;
    text-decoration: underline;
    text-decoration-color: color-mix(
      in srgb,
      var(--color-theme-text) 45%,
      transparent
    );
    text-decoration-thickness: 2px;
    text-underline-offset: 0.2em;
    transition: text-decoration-color 150ms ease;
  }

  .seo-md :global(a:hover),
  .seo-md :global(a:focus-visible) {
    text-decoration-color: var(--color-theme-text);
  }

  .winter-villain-share .seo-md :global(a) {
    color: var(--link);
    text-decoration-color: color-mix(in srgb, var(--link) 45%, transparent);
  }

  .winter-villain-share .seo-md :global(a:hover),
  .winter-villain-share .seo-md :global(a:focus-visible) {
    text-decoration-color: var(--link);
  }

  .winter-villain-share {
    --color-bg-primary: #08111f;
    --color-bg-surface: #0e1a2c;
    --color-text-primary: #f2f7fc;
    --color-text-muted: #b3c6da;
    --color-text-dim: #8fa8c0;
    --color-accent-primary: #a9d6f2;
    --color-accent-secondary: #d64541;
    --color-accent-dim: #7fb3d9;
    --color-accent-dark: #4a7ca5;
    --color-border-primary: rgb(169 214 242 / 0.35);
    --color-danger: #e0655f;
    --link: #a9d6f2;
    --icon-interactive: #d64541;
    --border-interactive: rgb(214 69 65 / 0.5);
    position: relative;
    overflow: hidden;
    background:
      radial-gradient(
        60rem 30rem at 85% -5%,
        rgb(169 214 242 / 0.14),
        transparent 60%
      ),
      radial-gradient(
        40rem 24rem at 0% 0%,
        rgb(214 69 65 / 0.1),
        transparent 55%
      ),
      linear-gradient(180deg, #08111f 0%, #0b1728 55%, #070d18 100%);
  }

  .winter-snow {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.35;
    background-image:
      radial-gradient(circle, rgb(255 255 255 / 0.9) 1px, transparent 1.6px),
      radial-gradient(circle, rgb(255 255 255 / 0.65) 1px, transparent 1.4px);
    background-size:
      180px 180px,
      120px 120px;
    animation: winter-snowfall 18s linear infinite;
  }

  @keyframes winter-snowfall {
    to {
      background-position:
        40px 360px,
        -30px 240px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .winter-snow {
      animation: none;
    }
  }

  .winter-villain-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 1.25rem;
    padding: 0.375rem 0.75rem;
    border: 1px solid rgb(214 69 65 / 0.55);
    border-radius: 999px;
    background: rgb(214 69 65 / 0.14);
    color: #f3c1bf;
    font-family: var(--font-header);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .winter-villain-share .seo-md {
    border-color: rgb(169 214 242 / 0.45);
    box-shadow:
      0 18px 40px rgb(0 0 0 / 0.45),
      inset 0 1px 0 rgb(255 255 255 / 0.08);
    background-image: radial-gradient(
      30rem 8rem at 50% 0%,
      rgb(169 214 242 / 0.1),
      transparent 70%
    );
  }

  .winter-villain-share :global(figure) {
    border-color: rgb(169 214 242 / 0.6);
    box-shadow:
      0 0 0 3px rgb(214 69 65 / 0.18),
      0 14px 30px rgb(0 0 0 / 0.5);
  }
</style>
