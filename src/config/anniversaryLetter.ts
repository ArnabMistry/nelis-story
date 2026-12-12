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
  salutation: string;
  paragraphs: string[];
  sections: LetterSection[];
}

const SALUTATION = "My nelicat,";

const PARAGRAPHS: string[] = [
  'I always wondered why do people even write love letters. There\'s a quote which says that, "I have so much love for you that I don\'t know what to do with it." I think that\'s exactly when someone decides to write a letter. That\'s when they decide to write everything they feel for you. The love within them is soo overflowing that they just have to send it to you. I think a letter is like a promise, no matter where you are, no matter where I\'m... whenever you think of me or miss me, you can read my words because my words, my feelings, my emotions for you are never going to change, and this letter is a witness to it. What I feel for you is overflowing from me, that\'s why I have to write this letter for you.',
  "It's honestly crazyy how 2 months have passed already. Not exactly passed, I should say I actually LIVED these 2 months. For I have started living since I met youu. Every single day since I met you has never been a day I didn't live. I hope you know that you are dealing w a boy who had decided to live a single life, UNTIL I MET YOU. Then you became the only wish I ever wanted, you became my answered prayers. My 3 AM talks with God finally paid off. I always thought love is not for me, it's something I am not getting in this lifetime or everr. I hope yk you make me feeelll soo loved, soo adored, soo understood. AAAHHHH, I'm so grateful for having you in my life, myy goldfishh.",
  "I always wondered how it is like to feel loved, how exactly it iss, how can a person become everything to someone. I thought it was cringe, all those couple things they do, everything was cringe to me, UNTIL I MET YOUU. And guess what? It's not cringe anymoree HAHAHAHAAH.",
  "Now I can understand how 1 person can become EVERYTHING to you. I love how everything you say and do has soo soo much effect on me. Even the little things you do get into my head. I frekin love everything about youu. It's like the only thing I wanna know about is myy nelii. I am absolutely in love with the person you are. The way you smile, the way your eyes are, the way you carry yourself, all the things you do, the way you react, even the way you get mad at me, the way you type for mee, AAAAHHH. The way you get on my nerves Ahahahah, the way you Ragebait me... AND YOUR VOICEEEE, I LOVE YOUR VOICE SOOO MUCH. I love hearing you talk, even when you're just telling me the most random things. And the sound of your laughhhh, babieee, I don't think you understand how much I love it. I could listen to you laugh over and over again and never get tired of it. Sometimes I just wanna make you laugh more just so I can hear it again AHAHAHAHAH. You don't even have to do anything extraordinary to make me happy. It's the little things, the way you talk, the way you laugh, the way you react to things, all those tiny little details that make you YOU. And I frekin love every bit of it.",
  "I don't think you realise how many little things about you I remember. Sometimes you say something so casually and I end up thinking about it for the rest of the day. The way you get excited about something, the way you tell me random things, the way you suddenly become all dramatic, the way you act like a little baby sometimes AHAHAHAHA. I don't think you understand how much I adore these little versions of you. You don't have to do anything extraordinary to make me fall for you. You being YOU is already more than enough. I love discovering every little thing about you, even the things you probably don't think twice about. It's all so very YOU, and I frekin love that.",
  "To me, home is not a place, it's a person. IT'S YOUU.",
  "I used to think home is a place with doors, rooms and all, but now home isn't walls or anything, and it isn't a place. It's how my shoulders drop, how I smile the second I see your face. Wherever you are sitting is where I belong. I spent years looking for home, but it was you all along. It really amazes me how I can find home and comfort thousands of miles away. No matter how different our language is, no matter how far we are, our culture, religion and all... we as humans crave love. We were made to love, and we will keep loving each otherr.",
  "And you know what, sometimes I think about the distance between us and it's honestly crazy. Thousands of miles apart, different countries, different surroundings, different time zones, and yet here we are. Two people who somehow found each other and ended up becoming such a huge part of each other's lives. And I think this distance is what makes us USSS. We are literally the 2 yearners AHAHAHAHAH. The waiting, the missing, the little moments when we wish we could just reach through the screen and hug each other, all of it. Distance isn't a bother to me, babie. If anything, it only gives me another reason to love you even harder. Of course I wish I could be beside you, hold your hand, hug you whenever I want and just exist next to you, but until that day comes, I'll keep loving you from wherever I am. The distance might decide where we live, but it doesn't get to decide how much you mean to me. And I hope you know that no amount of miles is ever going to make me love you any less.",
  "I have soo many things I wanna do with youuu. I wanna go on random dates, walk beside you while holding your hand, take the most unserious pictures together, try all the food you keep telling me about, go to places we've only talked about, watch movies while cuddling, and annoy you in person AHAHAHAHA. I wanna experience all those ordinary little things with you. I wanna know what it's like to hear your laugh right beside me instead of through a screen, to look at you while you're talking, to hug you after a long day, to hold your hand without having to say goodbye because a call is ending. I wanna make silly memories, have random adventures, get lost somewhere together, and probably argue about the most insignificant things HAHAHAHA. I don't need every moment to be extraordinary. I just want to experience ordinary life with you, because somehow I know even the most boring day would become special if you're in it. I want the little things, the big things, the random unplanned things, ALL OF IT WITH YOUU.",
  "There will be ups and downs in the road ahead of us, unseen challenges and all, but everything seems a lil lighter just bcoz you are with me. We are in this together. We will make it through, we always do. I know we won't always have perfect days, and there might be times when things get difficult, but I want us to keep understanding each other, keep communicating, keep learning each other and keep choosing to make things work. I don't expect us to be perfect, I just want us to keep growing together. I want to keep discovering new things about you even after months and years, I want us to keep having our silly little moments, our random conversations, our laughs, our arguments over absolutely NOTHING AHAHAHAHA, and everything that makes us US.",
  "Once again, HAPPY 2 MONTHS TO USSS, MY LOVEEE. I don't know what the future has written for us, but I know I'm genuinely happy that I get to experience this chapter of my life with you. And if I could go back and choose again, I'd still want to meet you, I'd still want to know you, and I'd still want to fall for you.",
  "And maybe someday, when we're finally together, you'll find this letter somewhere and read it again. Maybe we'll laugh at how dramatic I was, maybe you'll tease me for all these spellings and stretched words AHAHAHAHAH. But I hope that when you read it, you'll remember that there was a boy thousands of miles away who had so much love for you that he genuinely didn't know what to do with it, so he sat down and wrote it all down.",
  "I hope whenever you miss me, whenever you need a little reminder of how much you mean to me, you come back to this letter. Because these are my feelings, my words, my heart, and they are all here for you.",
  "I love youuu, my neliicat. Happy 2 months to us. Here's to all the little chapters we haven't written yet. ♡",
];

function buildSections(): LetterSection[] {
  const sections: LetterSection[] = [
    {
      id: "letter-salutation",
      kind: "salutation",
      text: SALUTATION,
    },
  ];

  PARAGRAPHS.forEach((paragraph, index) => {
    const isLast = index === PARAGRAPHS.length - 1;
    sections.push({
      id: `letter-p-${index + 1}`,
      kind: index === 0 ? "opening" : "paragraph",
      text: paragraph,
      accent: isLast ? { text: "♡", tone: "crimson" } : undefined,
    });
  });

  return sections;
}

export const ANNIVERSARY_LETTER: AnniversaryLetterContent = {
  metaLabel: "TWO MONTHS",
  salutation: SALUTATION,
  paragraphs: PARAGRAPHS,
  sections: buildSections(),
};
