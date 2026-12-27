<script lang="ts">
  import type { Snippet } from "svelte";
  import {
    providePhoneChrome,
    type PhoneChrome,
  } from "#lib/stores/ui/phone-chrome.svelte.js";
  import PhoneTopBar from "../PhoneTopBar.svelte";

  let { chrome, children }: { chrome: PhoneChrome; children: Snippet } =
    $props();
  // svelte-ignore state_referenced_locally
  providePhoneChrome(chrome);
</script>

<PhoneTopBar {children} />
