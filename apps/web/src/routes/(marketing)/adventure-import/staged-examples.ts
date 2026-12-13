export const STAGED_MANIFEST_EXAMPLE = `{
  "kind": "codex-cryptica.adventure-checkpoint",
  "manifestVersion": 1,
  "status": "partial",
  "metadata": {
    "formatVersion": "adventure-json/v1",
    "id": "long-sample",
    "title": "Long Sample",
    "version": "1.0.0",
    "premise": {
      "background": "A border town and a ridge tower.",
      "hook": "Find out why the beacon went dark."
    },
    "source": {
      "title": "Long Sample",
      "license": "CC0-1.0"
    }
  },
  "source": {
    "fileName": "long-sample.pdf",
    "pageCount": 80,
    "unreadable": []
  },
  "sections": [
    {
      "key": "s01",
      "title": "The Town",
      "pages": {
        "from": 1,
        "to": 40
      },
      "idPrefix": "town-",
      "chunkFile": "chunk-01.json",
      "owns": [
        {
          "id": "town-loc-square",
          "collection": "locations",
          "page": 3
        },
        {
          "id": "town-actor-reeve",
          "collection": "actors",
          "page": 5
        },
        {
          "id": "town-scene-meeting",
          "collection": "scenes",
          "page": 4
        }
      ],
      "expectedCounts": {
        "locations": 1,
        "actors": 1,
        "scenes": 1
      }
    },
    {
      "key": "s02",
      "title": "The Ridge",
      "pages": {
        "from": 41,
        "to": 80
      },
      "idPrefix": "ridge-",
      "chunkFile": "chunk-02.json",
      "owns": [
        {
          "id": "ridge-loc-tower",
          "collection": "locations",
          "page": 45
        },
        {
          "id": "ridge-clue-oil",
          "collection": "clues",
          "page": 50
        }
      ],
      "expectedCounts": {
        "locations": 1,
        "clues": 1
      }
    }
  ],
  "sharedIds": [],
  "completed": [
    {
      "section": "s01",
      "file": "chunk-01.json",
      "counts": {
        "locations": 1,
        "actors": 1,
        "scenes": 1
      }
    }
  ],
  "pending": [
    {
      "id": "ridge-loc-tower",
      "referencedBy": "town-actor-reeve",
      "expectedIn": "s02"
    }
  ],
  "gaps": []
}`;

export interface StagedFailureMode {
  problem: string;
  signs: string;
  fix: string;
}

/** The three distinct ways a long conversion goes wrong, and what to do. */
export const STAGED_FAILURE_MODES: StagedFailureMode[] = [
  {
    problem: "The assistant cannot read the document",
    signs:
      "It answers from the title, cannot quote a line you name from page 10, ignores a link you gave it, or pages look scanned or garbled.",
    fix: "Ask it to quote the first line of a page you pick. If it cannot, give it the text instead: paste each section, or use an OCR'd copy. Do not continue with a source it cannot read.",
  },
  {
    problem: "The input is too large",
    signs:
      "Later chapters are missing or thinly covered, or it says it is summarising.",
    fix: "Use smaller sections in Stage 1 (about 10 pages), and start a fresh chat for each pass and paste the full conversion prompt, the manifest and the section key, so earlier text does not crowd out the section.",
  },
  {
    problem: "The output is too large",
    signs:
      "The JSON stops mid-way, has no closing brace, or the assistant replies that it shortened the result.",
    fix: "Convert smaller sections, one file per section. Never ask it to continue a cut-off JSON reply: redo that section in two.",
  },
];
