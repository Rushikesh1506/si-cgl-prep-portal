/* orbit-plan.js — the paired 12-week APPSC Group 2 plan shown in the ORBIT sidebar.
   Condensed from Context/NEw Updated Context/Week_by_Week_Master_Plan.md
   (P01–P12 screening phase, M01–M20 mains phase). Schedule only: no lesson
   content. Dates are the plan's estimates, not APPSC-announced dates. */
"use strict";

window.OrbitPlan = (function () {
  const P = (id, dates, ratio, focus, pre, mains, kind) => ({ id, mainsId: id === "P11" || id === "P12" ? null : "M" + id.slice(1), phase: "PRELIMS", dates, ratio, focus, kind: kind || "TEACH", prelims: pre, mains: mains || [] });
  const M = (id, focus, streams, kind) => ({ id, phase: "MAINS", dates: "", ratio: "", focus, kind: kind || "TEACH", prelims: [], mains: streams });

  const weeks = [
    P("P01", "Nov 6–12", "60:40", "Orientation + foundations", [
      ["History", "Timelines, sources, Indus Valley, Early & Later Vedic"],
      ["Geography", "Solar system, Earth's motions, interior, rocks, plates"],
      ["Society", "Indian society, family, marriage, kinship"],
      ["Mental Ability", "Number system, HCF/LCM, series, odd-one-out"],
    ], [["Constitution", "Making of the Constitution, Preamble, salient features"], ["AP History", "Prehistoric Andhra, sources"], ["Economy", "National income"], ["S&T", "Science & technology policy"]]),
    P("P02", "Nov 13–19", "60:40", "Religions to empires", [
      ["History", "Buddhism, Jainism, Mauryas"],
      ["Geography", "Earthquakes, volcanoes, landforms"],
      ["Society", "Caste, tribe, ethnicity, religion"],
      ["Mental Ability", "Fractions, percentages, ratio; coding-decoding"],
    ], [["Constitution", "Fundamental Rights, Art. 12–18"], ["AP History", "Satavahanas"], ["Economy", "GDP vs GVA"]]),
    P("P03", "Nov 20–26", "60:40", "Guptas, atmosphere, freedoms", [
      ["History", "Guptas, Harshavardhana"],
      ["Geography", "Atmosphere, winds, rainfall; oceans, tides"],
      ["Society", "Stratification, casteism, discrimination"],
      ["Mental Ability", "Interest; analogies; ranking"],
    ], [["Constitution", "Art. 19–22"], ["AP History", "Ikshvakus, Vishnukundins"], ["Economy", "Real vs nominal GDP, growth vs development"]]),
    P("P04", "Nov 27–Dec 3", "60:40", "Medieval India, Indian relief", [
      ["History", "Cholas, Delhi Sultanate, Bhakti & Sufi"],
      ["Geography", "Monsoon; Himalayas, plains, plateau; drainage"],
      ["Society", "Communalism, regionalism; crimes against women"],
      ["Mental Ability", "Time & work; directions; blood relations"],
    ], [["Constitution", "Art. 23–32, writs, DPSP, Duties"], ["AP History", "Eastern Chalukyas, Andhra Cholas"], ["Economy", "Planning, NITI Aayog, 1991 reforms"], ["S&T", "S&T policy and missions"]]),
    P("P05", "Dec 4–10", "60:40", "Mughals, rivers and soils", [
      ["History", "Mughals, Marathas, arrival of Europeans"],
      ["Geography", "Rivers, soils, vegetation of India & AP"],
      ["Society", "Women, gender, child protection, youth"],
      ["Mental Ability", "Trains, boats & streams; timed arithmetic"],
    ], [["Constitution", "Amendments, basic structure"], ["AP History", "Kakatiyas"], ["Economy", "Money, RBI"], ["S&T", "ISRO and space"]]),
    P("P06", "Dec 11–17", "60:40", "British rule, resources, hazards", [
      ["History", "Company rule, Plassey/Buxar, land revenue"],
      ["Geography", "Agriculture, minerals, industry; disasters"],
      ["Society", "Safeguards for SC/ST, women, children, PwD"],
      ["Mental Ability", "Data tables and charts; statements & conclusions"],
    ], [["Constitution", "President, PM, Governor, CM, legislature"], ["AP History", "Vijayanagara, Telugu literature"], ["Economy", "Banking, inflation, fiscal policy"], ["S&T", "DRDO, Digital India"]]),
    P("P07", "Dec 18–24", "60:40", "1857 and reform movements", [
      ["History", "Revolt of 1857, reform movements, early Congress"],
      ["Geography", "Transport, industry, trade; population"],
      ["Society", "SC/ST/BC welfare, minorities, institutions"],
      ["Mental Ability", "Arguments, courses of action; Venn, arrangements"],
    ], [["Constitution", "Parliament, courts, judicial review"], ["AP History", "Andhra under the Company, 1857"], ["Economy", "Taxes, GST, budget, FRBM"], ["S&T", "Energy and renewables"]]),
    P("P08", "Dec 25–31", "60:40", "Freedom struggle, AP geography", [
      ["History", "Swadeshi to Quit India"],
      ["Geography", "AP physiography and economy; migration, urbanisation"],
      ["Society", "Welfare, education, health, poverty"],
      ["Mental Ability", "Critical reasoning; hard data sets"],
    ], [["Constitution", "Centre–State relations, RTI, Lokpal"], ["AP History", "Justice Party, kisan movements"], ["Economy", "Balance of payments, FDI"], ["S&T", "Ecology, biodiversity"]]),
    P("P09", "Jan 1–7", "70:30", "Independence and integration", [
      ["History", "Independence, partition, states reorganisation"],
      ["Geography", "Human and economic geography; disaster cycle"],
      ["Society", "Welfare laws; case scenarios"],
      ["Mental Ability", "Mixed timed practice, skip decisions"],
    ], [["Constitution", "Commissions, elections, anti-defection"], ["AP History", "Andhra movement, 1953, 1956"], ["Economy", "AP GSDP and budget"], ["S&T", "Waste and pollution"]]),
    P("P10", "Jan 8–14", "70:30", "Screening closure: check every topic", [
      ["History", "Full check, ancient to modern"],
      ["Geography", "Full check, physical to human"],
      ["Society", "Full check, all welfare groups"],
      ["Mental Ability", "Full check, all five areas"],
    ], [["Constitution", "Local government, 73rd–74th"], ["AP History", "1956–2014 overview"], ["Economy", "AP agriculture, industry, IT"], ["S&T", "Climate change, SDGs, health"]]),
    P("P11", "Jan 15–21", "", "Screening mocks only", [["Mocks", "Full 150-question mocks with error review"], ["Current affairs", "Dated digest; maps, timelines, formulas"]], [], "MOCK"),
    P("P12", "Jan 22–28", "", "Final week before screening", [["Mocks", "2–4 full mocks; weak areas only"], ["Rest", "Last 48 hours: short recall and rest"]], [], "MOCK"),

    M("M01", "Foundations, second pass", [["AP History", "Prehistory, sources, Satavahana origins"], ["Constitution", "Evolution, Constituent Assembly, Preamble"], ["Economy", "National income and measurement"], ["S&T", "Science policy history"]]),
    M("M02", "Satavahanas, salient features", [["AP History", "Satavahana society, Buddhist sites; Ikshvakus"], ["Constitution", "Nature and salient features"], ["Economy", "Sectors, growth vs development, HDI"], ["S&T", "ISRO, launch vehicles"]]),
    M("M03", "Vengi, Fundamental Rights", [["AP History", "Vishnukundins, Eastern Chalukyas"], ["Constitution", "Art. 12–18"], ["Economy", "Planning, NITI Aayog, 1991"], ["S&T", "DRDO, missiles"]]),
    M("M04", "Andhra Cholas, Art. 19–22", [["AP History", "Andhra Cholas, dynasty comparison"], ["Constitution", "Art. 19–22"], ["Economy", "Money, RBI, monetary tools"], ["S&T", "IT, Digital India, cyber"]]),
    M("M05", "Kakatiyas, remedies", [["AP History", "Kakatiyas and minor dynasties"], ["Constitution", "Art. 23–32, writs, DPSP, Duties"], ["Economy", "Banking, inflation"], ["S&T", "Nuclear programme"]]),
    M("M06", "Telugu literature, basic structure", [["AP History", "Andhradesa 11th–16th c., poets, temples"], ["Constitution", "FR–DPSP, basic structure"], ["Economy", "Taxes, GST, budget"], ["S&T", "Energy sources"]]),
    M("M07", "Vijayanagara, executive", [["AP History", "Vijayanagara"], ["Constitution", "President, PM, Governor, CM"], ["Economy", "BoP, forex, FDI"], ["S&T", "Energy policy, biofuels"]]),
    M("M08", "Europeans, legislature", [["AP History", "European companies, trading centres"], ["Constitution", "Parliament and state legislatures"], ["Economy", "Budget and RBI together"], ["S&T", "Ecology, ecosystems"]]),
    M("M09", "1857 in Andhra, judiciary", [["AP History", "British rule, 1857 in Andhra"], ["Constitution", "Supreme Court, High Courts"], ["Economy", "Agriculture, MSP, PDS"], ["S&T", "Biodiversity, protected areas"]]),
    M("M10", "Awakening, federal powers", [["AP History", "Socio-cultural awakening, Justice Party"], ["Constitution", "Union–State powers"], ["Economy", "Agri credit, cooperatives"], ["S&T", "Biodiversity treaties"]]),
    M("M11", "Nationalism in Andhra", [["AP History", "National movement in Andhra 1885–1947"], ["Constitution", "Constitutional bodies, NHRC, RTI, Lokpal"], ["Economy", "Industrial policy"], ["S&T", "Solid waste"]]),
    M("M12", "Peasant movements, reform commissions", [["AP History", "Socialists, kisan, anti-zamindari"], ["Constitution", "Rajamannar, Sarkaria, Punchhi"], ["Economy", "Services, IT/ITES"], ["S&T", "Pollution"]]),
    M("M13", "Literature, elections", [["AP History", "Nationalist poetry, women's role"], ["Constitution", "Parties, elections, anti-defection"], ["Economy", "AP economy, GSDP"], ["S&T", "GM crops, biotech"]]),
    M("M14", "Andhra movement, decentralisation", [["AP History", "Andhra movement, Mahasabhas"], ["Constitution", "Balwant Rai & Ashok Mehta"], ["Economy", "AP budget"], ["S&T", "Global warming"]]),
    M("M15", "Andhra State 1953, local bodies", [["AP History", "Press, library movement, 1953"], ["Constitution", "73rd/74th Amendments"], ["Economy", "AP agriculture and allied"], ["S&T", "Ozone, acid rain, SDGs"]]),
    M("M16", "Formation of AP 1956", [["AP History", "Visalandhra, Gentlemen's Agreement, 1956"], ["Constitution", "Integrated question sets"], ["Economy", "AP industrial policy, MSMEs"], ["S&T", "Health and disease"]]),
    M("M17", "1956–2014, simulations", [["AP History", "1956–2014, bifurcation"], ["Constitution", "75-mark simulation"], ["Economy", "AP services, IT policy"], ["S&T", "Current S&T"]]),
    M("M18", "Full unit audit", [["AP History", "All five units checked"], ["Constitution", "All five units checked"], ["Economy", "All five units checked"], ["S&T", "All five units checked"]]),
    M("M19", "Mains mocks only", [["Paper I", "AP History + Constitution mocks"], ["Paper II", "Economy + S&T mocks"]], "MOCK"),
    M("M20", "Final mains week", [["Recall", "Dates, poets, commissions, figures"], ["Mocks", "Full mocks, error review"]], "MOCK"),
  ];

  return {
    weeks: weeks.filter((w) => w.phase === "PRELIMS"),
    week: (id) => weeks.filter((w) => w.phase === "PRELIMS").find((w) => w.id === id || w.mainsId === id) || null,
    /* Week 1 is the only published packet; P11/P12 and M11–M20 pairing remains an owner decision. */
    openIds: ["P01"],
  };
})();
