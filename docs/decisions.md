# Why docplan is this way

Read this before you propose one of these ideas again. The numbers are from December 2026, on copies of two real
projects: a website with 16 questions, and a web app with its API with 47. "41 of 47" means that the right section was in
the first five results. Small numbers: a difference of one question can be chance.

An idea stays only when the right section comes first more often in one project, none is lost from the first five in
either, and the tokens don't go up. [Contributing](../CONTRIBUTING.md#trying-an-idea) says how to try one.

## Why embeddings are an optional add-on

They find more when a question doesn't use the words of the documents, but they need a model of 34 MB, and docplan is a
hundred times smaller. So they come in a package of their own, with its own releases, and docplan works the same without it.

Until 0.4.1 there were none. The first test, with 47 questions, brought one or two more to the first place and lost one or
two of 55 code names. The second one had whole questions in everyday words, and searched for code names only by words:

| Questions                      | First, before and after | First five, before and after | Tokens |
| ------------------------------ | ----------------------- | ---------------------------- | ------ |
| Web app, 148 in everyday words | 32, 43                  | 71, 87                       | -23%   |
| Web app, 58 of ours            | 39, 42                  | 57, 57                       | -10%   |
| Web app, 54 of ours reworded   | 35, 40                  | 52, 52                       | -13%   |
| Website, 16 of ours            | 12, 13                  | 16, 16                       | -2%    |
| Website, 12 in everyday words  | 3, 6                    | 10, 11                       | -21%   |
| Web app, 452 code names        | 378, 378                | 450, 450                     | 0%     |

What decided how it works:

| Choice                                          | What happened with the other one                                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Add both rankings, with meaning at half weight  | With 0.7, six more came first (150 of 288, vs 144), but one left the first five. With 0.3, nine fewer came first |
| Search for code names only by words             | They cost 25% more tokens in the web app, and twice as many on the website                                       |
| Let the words choose the part of a long section | When meaning chose it, four answers were lost, and our 58 questions cost three times as many tokens              |
| The bge-small model                             | MiniLM is smaller, but lost right answers, and cost 51% more tokens in one set                                   |
| The engine as WebAssembly, without native files | The usual library takes 377 MB, since it has the native files of every system                                    |
| A program that docplan starts                   | Inside docplan, a model that fails could stop the search                                                         |

The weight was chosen with these same questions. On docplan's own documents, which had no part in it, 4 of 10 new questions got
better results and none got worse, as judged by the agent that wrote them.

## Why there is no API or MCP server

It would return the same text that the commands print, and add a server to run and to set up in each agent. The agents that
docplan works with can already run a command.

## Why docplan never calls a model

docplan never uses an LLM to rewrite a question or to summarize a section. The agent that runs it is the model: it chooses
the words, reads the result and searches again. So docplan needs no account and no key, sends nothing anywhere, and gives
the same answer to the same question. The model of the optional add-on doesn't write anything: it only says how close two
texts are.

## Why it uses Node's own SQLite

There is nothing else to install. An npm driver would add a dependency with a native binary, and the `sqlite3` command,
which 0.2.0 used, had to be on the computer. That is why the minimum is Node 22.16: 22.13, 22.14 and 22.15 have no
full-text search. Only `src/shared/sqlite.ts` uses it, so a change in Node's functions stays there.

## Why files are read synchronously

Each command is a program of its own that does one thing and ends, so nothing else waits while it reads. Reading
asynchronously would take the same memory: the whole text is there either way. What matters is how many documents are in
memory at once, so the index is built one document at a time. For 20 MB of markdown in 1,000 files, that went from 141 MB
to 73 MB. One document is still read whole, and a single file of 20 MB takes about 220 MB. Such a file is some five
million tokens, which no agent could read.

## Why a long section is ranked whole and then narrowed

A part has fewer of the question's words than its section. Splitting long sections into chunks before ranking them took
three questions of 47 out of the first place. So the whole section is ranked, and then its best part is printed. That took the tokens of the web app's
questions from 112,279 to 99,711 without moving any result.

## Why there is no choice of search strategy

We compared six rankings by kind of question. Even picking the best one for each question would bring at most two more
right sections first in any group. If one ever wins clearly in a situation that can be described, it can become a setting
that `benchmark` recommends for a project.

## Why it doesn't index the source code

Grep finds a name in one step. In our test with an agent, docplan didn't help when the answer was only in the code.

## Why agents search with the whole question

Until 0.3.0 the instructions asked for names and nouns. Then an agent that couldn't see the documents worded every
question of both projects in three ways:

| Search with              | Web app, first | Web app, first five | Tokens  | Website, first | Tokens |
| ------------------------ | -------------- | ------------------- | ------- | -------------- | ------ |
| Names and nouns          | 29 of 54       | 47 of 54            | 103,039 | 12 of 16       | 8,850  |
| The whole question       | 31 of 54       | 51 of 54            | 69,569  | 12 of 16       | 9,103  |
| A guess of the answer    | 31 of 54       | 45 of 54            | 120,638 | 15 of 16       | 9,111  |
| The question and a guess | 33 of 54       | 47 of 54            | 152,097 | 15 of 16       | 9,118  |

An agent that writes nouns adds some of its own, such as "duplicate" or "attachments", and those find other sections. We
kept the whole question although it took 3% more tokens on the website. A guess helped there, but lost right answers in the
web app.

Should I search with keywords or a full sentence? With the full question, as someone would ask it.

## Why there is no field for questions in the header

An agent wrote up to four questions for each document, without seeing ours. In the header, searched like `keywords`, they
raised the tokens of the web app's questions from 59,893 to 93,307 and lost one from the first five: they bring up every
section of the document. As the last line of the section that answers each one, they found one more in the first five there,
with 51,847 tokens, and put one more first in both projects. So the [guide](guide.md) says to write them in the text.

A new plan asks for them in each phase, because whoever plans it knows what people will ask. In our test, an open plan with
all of those questions didn't take the place of any document. Whether questions written that early work as well isn't tested.

`check` warns about a question that finds another section first: 18 of 151 in the web app. Without those 18 the results
were the same, so the warning doesn't say to take them out.

Can a document list its questions in the header? No, each one goes in the section that answers it.

## Why a closing question doesn't choose the part of a long section

A long section is still found by its question, but the question doesn't choose the part that is shown. In 0.4.0 it did, and
the end of the section came up. We searched for the 20 questions that ended long sections in the web app, in their own words.
Without them in the parts, 17 searches showed another part: 11 now had the answer or more of it, 4 showed the start of a
table instead of its end, and 2 were no better. An agent judged that by reading them.

## What was tried and dropped

| Idea                                                          | What happened                                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Search the headings above a section, and its document's title | No real question improved. Only searches made from those same words did |
| Put sections with more of the question's words first          | 9 of 24 came first instead of 12, and the tokens went up by a third     |
| Fewer results from the same document                          | A strict limit hid right answers, and a loose one changed nothing       |
| Synonyms from a dictionary (WordNet)                          | 33 of 47 in the first five instead of 41                                |
| Add words from the best results to the question               | Found no more                                                           |
| Rank higher the words that are near each other                | Found no more                                                           |
| Add the rank of a section's best part                         | Found no more                                                           |
| Split long sections by hand                                   | Two were split, and it didn't help. `doctor` now suggests it last       |
| Let `doctor` list sections with only a diagram or a table     | 32 of the 34 it listed were tables, most of them fine as tables         |
| Search the docs and grep the code in the same step            | 69,000 tokens for a question about both, instead of 46,000              |
| Print where the code names in the best section are defined    | Right for none of the three questions that needed a place in the code   |
| Point to grep when a search is only a code name               | None of 78 searches in real work was one                                |

Words that say little, such as "they", "have" and "many", are ignored: one more question came first. "get" and "not" still
count, because they mean something in "GET /orders" and "not found".

## What the test with an agent can't prove

It is in the [README](../README.md#with-an-agent): 23% fewer tokens in total, but 42% more for a question that needed both
the docs and the code. It was one project, four questions and three runs each, and the same question can take almost twice
as many tokens from one run to the next. It says nothing about long sessions or projects with poor docs.

The question that got worse asked for two limits and where the code sets them. With docplan the agent read less text, but
took more steps, and each step sends the whole conversation again. The section gave the limits without the names of their
constants, so it still had to look in the code. For a value and its place, grep alone is cheaper.
