<script lang="ts">
  import LegalDocument from "#lib/components/LegalDocument.svelte";
  let { data } = $props();
</script>

<LegalDocument
  fileName="SUPPORT.md"
  title="Help and Support"
  initialContent={data.content}
/>
