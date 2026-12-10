<script lang="ts">
  import TopicJobHubPage from "#lib/components/topics/TopicJobHubPage.svelte";
  import { CRIME_CAMPAIGNS_TOPIC_CONFIG } from "#lib/content/topics/crime-campaigns.js";
  import { publicThemeStore } from "#lib/stores/public-theme.svelte.js";
  import { themeBootstrapScript } from "#lib/theme/theme-bootstrap.js";

  const themeBootstrap = themeBootstrapScript("modern");

  $effect(() => {
    publicThemeStore.setTheme("modern");
  });
</script>

<svelte:head>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html themeBootstrap}
</svelte:head>

<TopicJobHubPage config={CRIME_CAMPAIGNS_TOPIC_CONFIG} />
