export interface LetterAccent {
  text: string;
  tone: "rose" | "crimson" | "subtle";
}

export interface LetterSection {
  id: string;
  kind: "title" | "salutation" | "opening" | "paragraph" | "signoff";
  text: string;
  /** Optional secondary line for compound sign-off blocks. */
  secondaryText?: string;
  /** Optional restrained colour emphasis matching exact substring in `text`. */
  accent?: LetterAccent;
}

export interface AnniversaryLetterContent {
  metaLabel: string;
  title: string;
  salutation: string;
  paragraphs: string[];
  signOff: {
    closing: string;
    signature: string;
  };
  sections: LetterSection[];
}

const PARAGRAPHS: string[] = [
  "happy two months, my love.",
  "can you believe it's already been two months? sometimes i look back and wonder how we went from two people who barely knew each other to becoming such a special part of each other's lives. it's actually crazy when i think about it. and i'm really happy that it happened.",
  "i don't even know where to begin, honestly. there's just so much i want to tell you.",
  "first, thank you. thank you for being here, for talking to me, for sharing little pieces of your day with me, and for letting me get to know you. thank you for all the random conversations, the silly jokes, the laughter, the little updates, and even the moments when we don't really have anything interesting to say. i still enjoy having you around, even when we're just talking about the most random things ever. HAHAHA.",
  "i think one of my favorite things about these past two months has been getting to know the little things about you. your favorite flower, your love for matcha, your music taste, your pretty pink and brown world, your love for cloudy skies, and all those tiny details you casually tell me. i remember them because they're yours. and i genuinely love learning more about you.",
  "i love your playful side, babee. your silly jokes, your random thoughts, your little kulit moments, and the way you can be so unserious sometimes. please don't ever think you have to hide that side of yourself around me. i don't want you to feel like you always have to be mature, composed, or have everything figured out. you can be silly with me. you can be dramatic. you can tease me. you can tell me the most nonsense thing that comes to your mind. i want all of that, too.",
  "and i hope you know that you don't have to be happy all the time either. you don't have to pretend that everything is okay just because we're talking. some days will be better than others, and that's alright. i want you to feel comfortable being yourself around me, even on the days when you don't feel like your best self.",
  "i know we're far away from each other, and sometimes i really wish things were different. i wish i could be there to see you after a long day, bring you something you like, make you laugh when you're being grumpy, or just sit beside you and do absolutely nothing. i'd love to experience all those ordinary little things with you. not everything has to be a special occasion. even the most boring day would feel nice if i got to spend it with you.",
  "but for now, i'll happily take our messages, pictures, calls, and all the little moments we get to share. i hope you know that even though there's a whole distance between us, i genuinely look forward to having you in my day.",
  "also, i'm sorry for the times i get impatient, misunderstand you, or don't express myself properly. i'm still learning, too. i don't want you to feel that you have to change the little things that make you who you are. i want to understand you better, and i want us to keep learning about each other without being afraid of making mistakes along the way.",
  "i don't know exactly what every day ahead of us will look like, but i hope we keep making memories. more random conversations, more laughter, more pictures, more little arguments over absolutely nothing, more matcha talks, more football discussions, and more moments where we look back and think, \"HAHAHA, remember when?\"",
  "i hope we get to do all the things we've talked about. i hope one day the distance is just something we remember, rather than something we have to deal with every day. and i hope i get to see you smile right in front of me instead of through a screen.",
  "for now, i just want you to know that i'm happy you're in my life. i'm happy i get to call you my babee, that i get to learn about you, and that i get to share a little part of my world with you.",
  "happy two months, pretty girl. thank you for being you. i hope you never forget how special you are to me.",
  "i love you, mahal ko. ♡",
];

const SIGN_OFF = {
  closing: "yours,",
  signature: "your Mr. Engineer",
};

const TITLE = "two months of us ♡";
const SALUTATION = "to my babee,";

function buildSections(): LetterSection[] {
  const sections: LetterSection[] = [
    {
      id: "letter-title",
      kind: "title",
      text: TITLE,
      accent: { text: "♡", tone: "subtle" },
    },
    {
      id: "letter-salutation",
      kind: "salutation",
      text: SALUTATION,
    },
  ];

  PARAGRAPHS.forEach((paragraph, index) => {
    let accent: LetterAccent | undefined;
    if (index === 0) {
      accent = { text: "my love", tone: "rose" };
    } else if (index === PARAGRAPHS.length - 1) {
      accent = { text: "♡", tone: "crimson" };
    }

    sections.push({
      id: `letter-p-${index + 1}`,
      kind: index === 0 ? "opening" : "paragraph",
      text: paragraph,
      accent,
    });
  });

  sections.push({
    id: "letter-signoff",
    kind: "signoff",
    text: SIGN_OFF.closing,
    secondaryText: SIGN_OFF.signature,
    accent: { text: SIGN_OFF.signature, tone: "rose" },
  });

  return sections;
}

export const ANNIVERSARY_LETTER: AnniversaryLetterContent = {
  metaLabel: "TWO MONTHS",
  title: TITLE,
  salutation: SALUTATION,
  paragraphs: PARAGRAPHS,
  signOff: SIGN_OFF,
  sections: buildSections(),
};
