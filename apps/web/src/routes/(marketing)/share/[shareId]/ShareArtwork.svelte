<script lang="ts">
  import {
    DEFAULT_SHARE_PORTRAIT_HEIGHT,
    DEFAULT_SHARE_PORTRAIT_WIDTH,
    isAllowedPortraitAssetUrl,
    type GeneratorShare,
    type SilhouetteDefinition,
  } from "schema";
  import { resolveShareThemeId } from "#lib/components/seo/generator-page-identity.js";
  import LibraryPicture from "#lib/components/ui/LibraryPicture.svelte";
  import SilhouetteGlyph from "#lib/components/ui/SilhouetteGlyph.svelte";

  let {
    share,
    portraitAlt,
    silhouette,
  }: {
    share: GeneratorShare;
    portraitAlt: string;
    silhouette: SilhouetteDefinition | null;
  } = $props();

  let portraitLoadFailed = $state(false);

  $effect(() => {
    void share.shareId;
    portraitLoadFailed = false;
  });

  const portraitUrl = $derived(
    isAllowedPortraitAssetUrl(share.metadata.portraitUrl)
      ? share.metadata.portraitUrl
      : undefined,
  );
  const resolvedThemeId = $derived(
    resolveShareThemeId(share.metadata.theme) ?? "workspace",
  );
</script>

{#if portraitUrl && !portraitLoadFailed}
  <figure
    class="w-24 aspect-[3/4] shrink-0 overflow-hidden rounded-2xl border border-theme-border bg-theme-surface shadow-sm sm:w-32"
    title={`AI illustration · ${portraitAlt}`}
  >
    <img
      src={portraitUrl}
      alt={portraitAlt}
      width={share.metadata.imageWidth ?? DEFAULT_SHARE_PORTRAIT_WIDTH}
      height={share.metadata.imageHeight ?? DEFAULT_SHARE_PORTRAIT_HEIGHT}
      loading="eager"
      decoding="async"
      referrerpolicy="no-referrer"
      class="h-full w-full object-cover object-top"
      onerror={() => (portraitLoadFailed = true)}
    />
  </figure>
{:else if !portraitLoadFailed && share.metadata.illustrationId}
  <LibraryPicture
    large
    mode="illustrations-first"
    theme={resolvedThemeId}
    subject={{
      illustrationId: share.metadata.illustrationId,
      type: share.generatorId,
      title: share.title,
      labels: share.metadata.labels,
    }}
  />
{:else if silhouette}
  <div
    class={[
      /* ui-check-ignore: Preserved /share silhouette graphic colour (3.88:1 in horror satisfies >=3:1 WCAG non-text contrast). */
      "hidden h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-theme-border bg-theme-surface p-3 text-theme-primary shadow-sm sm:flex",
    ]}
  >
    <SilhouetteGlyph {silhouette} eager />
  </div>
{/if}
