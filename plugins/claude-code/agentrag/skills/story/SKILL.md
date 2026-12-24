---
description: Draft a user story from a need, grounded in your Terrier Hub product documentation and connected code repositories. Use when a product owner wants a story, acceptance criteria or a functional note that matches what the product and code actually do.
argument-hint: <need or feature idea> [folderId]
allowed-tools: mcp__plugin_agentrag_agentrag__list_wikis, mcp__plugin_agentrag_agentrag__wiki_index, mcp__plugin_agentrag_agentrag__wiki_search, mcp__plugin_agentrag_agentrag__wiki_read_page, mcp__plugin_agentrag_agentrag__wiki_graph, mcp__plugin_agentrag_agentrag__wiki_trace, mcp__plugin_agentrag_agentrag__outline_document, mcp__plugin_agentrag_agentrag__grep_passages, mcp__plugin_agentrag_agentrag__search_knowledge_base, mcp__plugin_agentrag_agentrag__search_exhaustive, mcp__plugin_agentrag_agentrag__read_passages, mcp__plugin_agentrag_agentrag__list_documents, mcp__plugin_agentrag_agentrag__list_repositories
---

Draft a user story for `$ARGUMENTS` from the user's Terrier Hub library. Write for a product
owner: plain language, no code in the story itself.

0. **Wiki first.** Call `list_wikis`. If a wiki covers the subject, use `wiki_search` and
   `wiki_read_page` to learn the related features, rules and vocabulary quickly, and
   `wiki_trace` from the feature or rule to the code that implements it (and from a code file to
   the features it serves). `wiki_graph` with `center` and `linkKinds` `uses,depends-on` shows what
   the change would touch. The wiki is model-written and only as recent as its `refreshedUtc`:
   use it to know where to look and what to ask, then confirm in steps 1 and 2. Never cite wiki
   pages as sources of the story; cite what you verify.
1. **What the product says.** Search the product documentation for the feature and its
   vocabulary: `grep_passages` on the key terms first, then `search_knowledge_base`, then
   `search_exhaustive` if needed. Read the best matches with `read_passages`.
2. **What the code does.** Call `list_repositories`. If a repository is connected:
   - Start from the files the wiki cited or `wiki_trace` returned. Call `outline_document` on
     them, then `read_passages` on the passages that hold the relevant declarations.
   - Otherwise grep the repository (pass its `folderId`) for precise code names found in step 1:
     screens, routes, entities, error messages, permissions. Matches with `definition: true` are
     declarations.

   Read around the matches to learn the current behaviour, the rules already enforced and what
   the change would touch. Code has no embeddings, so the semantic searches do not see it.
3. **Write the story** in the user's language:
   - title;
   - "As a … I want … so that …";
   - context: current behaviour, with what the documentation says and what the code does, and
     any difference between the two;
   - acceptance criteria as testable Given / When / Then statements;
   - out of scope, and open questions for anything the sources do not settle.
4. **Sources.** List the document passages (title and passage number) and code locations
   (`path:line`, with the repository's synchronised commit) each statement relies on.

Do not invent behaviour. Where neither the documentation nor the code establishes something,
put it under open questions rather than in the acceptance criteria. If no repository is
connected, say the story is based on documentation only.
