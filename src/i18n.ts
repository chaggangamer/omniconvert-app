const hindi: Record<string, string> = {
  "Convert": "बदलें", "Download": "डाउनलोड", "Queue": "कतार", "History": "इतिहास",
  "Settings": "सेटिंग्स", "Convert files": "फ़ाइलें बदलें", "Source files": "स्रोत फ़ाइलें",
  "Output options": "आउटपुट विकल्प", "Browse files": "फ़ाइलें चुनें",
  "Drag and drop files": "फ़ाइलें खींचकर यहाँ छोड़ें", "Drop files here": "फ़ाइलें यहाँ छोड़ें",
  "Format": "फ़ॉर्मैट", "Appearance": "दिखावट", "System": "सिस्टम",
  "Light": "हल्का", "Dark": "गहरा", "Language": "भाषा", "Accent color": "मुख्य रंग",
  "Compress": "आकार घटाएँ", "Resize image": "चित्र का आकार बदलें",
  "Remove metadata": "मेटाडेटा हटाएँ", "Create archive": "आर्काइव बनाएँ",
  "Merge PDF": "पीडीएफ जोड़ें", "Split PDF": "पीडीएफ बाँटें",
  "Convert, compress and organize files on your device.": "अपने डिवाइस पर फ़ाइलें बदलें, उनका आकार घटाएँ और उन्हें व्यवस्थित करें।",
};

export function translate(language: "en" | "hi", text: string) {
  return language === "hi" ? hindi[text] ?? text : text;
}
