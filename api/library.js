
async function searchBooks(query) {
  const q = clean(query, 160);

  if (q.length < 2) {
    return {
      books: [],
      message: "Kamida 2 ta belgi kiriting."
    };
  }

  if (blocked([q])) {
    return {
      books: [],
      blocked: true,
      message: "Bu mavzu kutubxona qoidalariga ko‘ra qidiruvdan chiqarilgan."
    };
  }

  const sources = [
    {
      name: "ZiyoNET",
      domain: "ziyonet.uz",
      url: "https://www.bing.com/search?q=" +
        encodeURIComponent("site:ziyonet.uz " + q)
    },
    {
      name: "Kitobxon",
      domain: "kitobxon.com",
      url: "https://www.bing.com/search?q=" +
        encodeURIComponent("site:kitobxon.com " + q)
    },
    {
      name: "Asaxiy Books",
      domain: "asaxiy.uz",
      url: "https://www.bing.com/search?q=" +
        encodeURIComponent("site:asaxiy.uz " + q + " kitob")
    },
    {
      name: "O‘zbekiston Milliy kutubxonasi",
      domain: "natlib.uz",
      url: "https://www.bing.com/search?q=" +
        encodeURIComponent("site:natlib.uz " + q)
    }
  ];

  const books = sources.map((source, index) => ({
    id: "uz_" + index + "_" + hash(q + source.name),
    source: source.name,
    title: q + " — " + source.name + " katalogidan qidirish",
    author: "",
    year: "",
    subjects: [],
    description:
      "Ushbu havola orqali " + source.name +
      " manbasida so‘ralgan kitobni qidiring.",
    language: ["uz"],
    openUrl: source.url,
    coverUrl: "",
    canReadOnline: false,
    downloadAllowed: false,
    downloadLinks: [],
    accessNote:
      "Kitob mavjudligi, o‘qish va yuklab olish huquqi manbaning o‘zida tekshiriladi."
  }));

  return {
    books,
    totalFound: books.length,
    sources: sources.map(source => ({
      name: source.name,
      url: "https://" + source.domain
    })),
    note:
      "O‘zbekiston kitob manbalariga qidiruv havolalari tayyorlandi. " +
      "Bu natijalar hali manbalardan avtomatik olingan kitoblar emas."
  };
}
