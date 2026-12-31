// Image catalogue. Captions retain the source view or sheet designation.
// Independent photographs are concept visualizations; Town imagery is reproduced
// from the applicant's published May HARC and December Preliminary PUD exhibits.
const viewGroups=[
 ["featured","Featured views"],["massing","Massing & scale"],["public","Public spaces"],["architecture","Design details"],["plans","Site & floor plans"],["elevations","Elevations & sections"]
];
function photo(file,title,category,credit,topic="housing",sheet=false){if(/^Town Design – Render by Livable Telluride/.test(title)||/illustrative render/.test(credit||""))credit="";return {file,title,category,credit,topic,sheet}}
const cOur="Independent Carhenge concept · December 20, 2026";
const cNew="Independent Carhenge concept · December 30, 2026";
const cTown="Town applicant / Design Workshop · May 2026 HARC";
const cTownModel="Independent massing model of the Town’s Dec. 16, 2026 HARC filing · not a Town exhibit · roofs modeled as simplified blocks from the Town’s elevation sheets, heights approximate · colors and trees illustrative · house and 60 ft pole shown for scale";
const cTownDec="Town applicant · Dec. 16, 2026 HARC preliminary review · supplemental aerial view";
const cTownPkt="Town applicant / Design Workshop · Dec. 16, 2026 HARC preliminary review";
const sOur="Independent Lot L concept · December 19, 2026";
const sTown="Town of Telluride / applicant · Dec. 17, 2026 preliminary PUD, Exhibit G";
const galleries={
 carhenge:{
  headline:"Carhenge comparison",
  kicker:"Lift 7 · Lots 34 & 34B",
  intro:"Two approaches to workforce housing, parking and a walkable neighborhood at the base of Chair 7.",
  hero:["carhenge-overview","town-carhenge-lt-overview"],
  featured:{our:["carhenge-overview","carhenge-promenade","carhenge-south-court-sept","carhenge-chair-terrace"],town:["town-carhenge-aerial-dec-2","town-carhenge-bridge"]},
  our:[
   photo("carhenge-north-arrival","North arrival, looking south","public",cNew+" · illustrative render","parking"),
   photo("carhenge-promenade","View 1 · Main promenade, looking south","public",cNew+" · illustrative render"),
   photo("carhenge-walkway","View 2 · Middle / East garden walk, looking south","public",cNew+" · illustrative render"),
   photo("carhenge-overview","Bird’s-eye from the river side, looking south","hero",cNew+" · illustrative render"),
  photo("carhenge-chair-terrace","View 4 · Chair 7 approach, looking east toward the plaza","public",cNew+" · illustrative render · camera location approximate","parking"),
   photo("carhenge-modular-hybrid","Hybrid modular construction · factory-built 13 × 27 ft modules with a panelized 6 ft field bay at the gables","architecture","Livable Telluride · hybrid modular study, December 21, 2026","housing",true),
   photo("carhenge-site-materials","Site materials character · paving, stone, timber, railings, siding, roofing and planting","architecture",cOur+" · material palette","housing",true),
   photo("carhenge-south-court-sept","View 5 · September sun at 1 pm · South courtyard, looking east","public",cNew+" · illustrative render · Sept. 30 at 1 pm, solar elevation about 49.6°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-south-court-dec","View 5 · December sun at 1 pm · South courtyard, looking east","public",cNew+" · illustrative render · Dec. 20 at 1 pm, solar elevation about 27.5°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-garden-north-sept","View 6 · September sun at 1 pm · Middle / East garden walk, looking north","public",cNew+" · illustrative render · Sept. 30 at 1 pm, solar elevation about 49.6°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-garden-north-dec","View 6 · December sun at 1 pm · Middle / East garden walk, looking north","public",cNew+" · illustrative render · Dec. 20 at 1 pm, solar elevation about 27.5°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-render-locations","Where each numbered view is taken from","public","Livable Telluride · approximate camera locations on L-101R","parking",true),
   photo("carhenge-plan","Proposed site · 134 homes","plans",cNew+" · C-03.1","parking",true),
   photo("carhenge-landscape","Landscape and raised entrances","plans",cNew+" · L-101R","parking",true),
   photo("carhenge-parking","Lower parking layout · 244 marked spaces","plans",cNew+" · P-62.4B · parking test fit, column grid not yet redone","parking",true),
   photo("carhenge-plan-west","West · raised dwelling level · 8 homes","plans",cNew+" · A-101W","housing",true),
   photo("carhenge-plan-west-upper","West · second and third floors · 17 homes","plans",cNew+" · A-102W / A-103W","housing",true),
   photo("carhenge-plan-middle","Middle · raised dwelling level, stairs and exits","plans",cOur+" · LS-03","housing",true),
   photo("carhenge-plan-east","East · raised dwelling level, stairs and exits","plans",cOur+" · LS-04","housing",true),
   photo("carhenge-plan-south","South wings · coordinated floor plans","plans",cOur+" · A-108AR","housing",true),
   photo("carhenge-elev-west","West · exterior elevations","elevations",cNew+" · A-301W","housing",true),
   photo("carhenge-elev-middle","Middle · exterior elevations","elevations",cOur+" · A-203R","housing",true),
   photo("carhenge-elev-east","East · exterior elevations","elevations",cOur+" · A-204R","housing",true),
   photo("carhenge-south-elevations","South · courtyard elevations","elevations",cOur+" · A-311R","housing",true),
   photo("carhenge-hillside-elevations","South · uphill and end elevations","elevations",cOur+" · A-312R","housing",true),
   photo("carhenge-gable-section","South hillside · gabled bay sections","elevations",cOur+" · A-109AR","housing",true),
   photo("carhenge-section","Building section · landscaped garage edge","elevations",cOur+" · P-63.1R","parking",true),
   photo("carhenge-gable-detail","Typical gable and private porch","architecture",cOur+" · A-313R","housing",true)
  ],
  town:[
   photo("town-carhenge-lt-overview","Town Design – Render by Livable Telluride · bird’s-eye from the river side, looking south","hero",""),
   photo("town-carhenge-plaza","Community plaza and park","public",cTown+" · p. 17"),
   photo("town-lt-render-1","Town Design – Render by Livable Telluride · View 9 · D2 interior residential court, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · not a Town render or a surveyed camera match"),
   photo("town-lt-render-bridge","Town Design – Render by Livable Telluride · View 3 · Arrival from Tomboy Bridge, based on the Town’s May 2026 render, looking south","public","Livable Telluride render based on the Town’s May 2026 bridge render · illustrative · not a Town render or a surveyed camera match"),
   photo("town-lt-render-3","Town Design – Render by Livable Telluride · View 7 · D1 / D2 central green corridor, looking south","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · not a Town render or a surveyed camera match"),
   photo("town-carhenge-bridge","View from Tomboy Bridge · May 2026 design","public",cTown+" · p. 16","parking"),
   photo("town-lt-render-6","Town Design – Render by Livable Telluride · View 6 · September sun at 1 pm · B / C and D1 / D2 access drive, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · Sept. 30 at 1 pm, solar elevation about 49.6°; building shadows are illustrative · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-lt-render-6-dec","Town Design – Render by Livable Telluride · View 6 · December sun at 1 pm · B / C and D1 / D2 access drive, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · Dec. 20 at 1 pm, solar elevation about 27.5°; building shadows are illustrative · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-lt-render-8","Town Design – Render by Livable Telluride · View 8 · September sun at 1 pm · D2 courtyard, looking east","public",""),
   photo("town-lt-render-8-dec","Town Design – Render by Livable Telluride · View 8 · December sun at 1 pm · D2 courtyard, looking east","public",""),
  photo("town-lt-render-east","Town Design – Render by Livable Telluride · View 1 · Walkway between the D and E buildings, from above, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-lt-render-10","Town Design – Render by Livable Telluride · West plaza between Buildings D1 and E1, looking east","public",""),
   photo("town-lt-render-11","Town Design – Render by Livable Telluride · View 4 · Arrival from the bridge, between Buildings A and B, looking south","public",""),
   photo("town-carhenge-river","Across the San Miguel River","public",cTown+" · p. 18"),
   photo("town-carhenge-evolution","Town design evolution · Sep. 2025 vs. May 2026","public",cTown+" · p. 19; earlier views shown for historical context","housing",true),
   photo("town-carhenge-dec-102","Site plan · December 2026 design","plans",cTownPkt+" · packet p. 102","housing",true),
   photo("town-carhenge-dec-240","Floor plans · Buildings A, B and C","plans",cTownPkt+" · packet p. 240","housing",true),
   photo("town-carhenge-dec-171","Floor plans · Buildings D1 and D2","plans",cTownPkt+" · packet p. 171","housing",true),
   photo("town-carhenge-dec-096","Floor plans · Buildings E1 to E4, basement and lower levels","plans",cTownPkt+" · packet p. 96","housing",true),
   photo("town-carhenge-dec-097","Floor plans · Buildings E1 to E4, upper levels and roof","plans",cTownPkt+" · packet p. 97","housing",true),
   photo("town-carhenge-plan","Proposed site plan · May 2026 design","plans",cTown+" · Exhibit C, p. 8","housing",true),
   photo("town-carhenge-section","Site section · building heights","elevations",cTown+" · p. 12","housing",true),
   photo("town-carhenge-dec-127","Combined elevations · Buildings A, B and C from the north (river side)","elevations",cTownPkt+" · packet p. 268","housing",true),
   photo("town-carhenge-dec-128","Combined elevations · Buildings A, B and C from the south","elevations",cTownPkt+" · packet p. 269","housing",true),
   photo("town-carhenge-dec-126","Combined elevations · Building A from the east","elevations",cTownPkt+" · packet p. 267","housing",true),
   photo("town-carhenge-dec-129","Combined elevations · Buildings B, D1 and E1 from the west","elevations",cTownPkt+" · packet p. 270","housing",true),
   photo("town-carhenge-dec-130","Combined elevations · Buildings E3, D2 and C from the east","elevations",cTownPkt+" · packet p. 271","housing",true),
   photo("town-carhenge-dec-237","Building A · all four elevations","elevations",cTownPkt+" · packet p. 237","housing",true),
   photo("town-carhenge-dec-238","Building B · all four elevations","elevations",cTownPkt+" · packet p. 238","housing",true),
   photo("town-carhenge-dec-239","Building C · all four elevations","elevations",cTownPkt+" · packet p. 239","housing",true),
   photo("town-carhenge-dec-167","Building D1 · east and court elevations","elevations",cTownPkt+" · packet p. 167","housing",true),
   photo("town-carhenge-dec-168","Building D1 · south, west and north elevations","elevations",cTownPkt+" · packet p. 168","housing",true),
   photo("town-carhenge-dec-169","Building D2 · court elevations","elevations",cTownPkt+" · packet p. 169","housing",true),
   photo("town-carhenge-dec-170","Building D2 · south, east and north elevations","elevations",cTownPkt+" · packet p. 170","housing",true),
   photo("town-carhenge-dec-086","Building E1 · east and west elevations","elevations",cTownPkt+" · packet p. 86","housing",true),
   photo("town-carhenge-dec-087","Building E1 · court and north elevations","elevations",cTownPkt+" · packet p. 87","housing",true),
   photo("town-carhenge-dec-088","Building E1 · south elevations","elevations",cTownPkt+" · packet p. 88","housing",true),
   photo("town-carhenge-dec-089","Building E2 · east and west elevations","elevations",cTownPkt+" · packet p. 89","housing",true),
   photo("town-carhenge-dec-090","Building E2 · court and north elevations","elevations",cTownPkt+" · packet p. 90","housing",true),
   photo("town-carhenge-dec-091","Building E2 · south elevations","elevations",cTownPkt+" · packet p. 91","housing",true),
   photo("town-carhenge-dec-092","Building E3 · east and west elevations","elevations",cTownPkt+" · packet p. 92","housing",true),
   photo("town-carhenge-dec-093","Building E3 · north and south elevations","elevations",cTownPkt+" · packet p. 93","housing",true),
   photo("town-carhenge-dec-094","Building E4 · east and west elevations","elevations",cTownPkt+" · packet p. 94","housing",true),
   photo("town-carhenge-dec-095","Building E4 · north and south elevations","elevations",cTownPkt+" · packet p. 95","housing",true),
   photo("town-carhenge-character","Architectural character references","architecture",cTown+" · p. 13; precedent imagery","housing",true),
   photo("town-carhenge-modular-plan","Building D unit plans, Levels 1 and 3 · what the filed layouts mean for modular construction","architecture","Town of Telluride, Dec. 16, 2026 HARC agenda packet, Exhibit C, Building D, p. 171 (plan excerpts)","housing",true),
   photo("town-carhenge-site-materials","Site material references","architecture",cTown+" · p. 10; precedent imagery","housing",true),
   photo("town-carhenge-floors","Architectural floor plans · five levels and roof","plans",cTown+" · p. 15","parking",true)
  ]
 },
 shandoka:{
  headline:"Shandoka Lot L comparison",
  kicker:"Mahoney Drive · Black Bear Road",
  intro:"Compare a shallow parking structure topped by a neighborhood park with the Town’s larger parking and housing complex.",
  hero:["shandoka-birdseye-river","town-lotl-lt-overview"],
  featured:{our:["shandoka-mahoney","shandoka-black-bear","shandoka-river","shandoka-field"],town:["town-lotl-lt-render-3","town-lotl-lt-render-5","town-lotl-lt-render-6","town-lotl-lt-overview"]},
  our:[
   photo("shandoka-birdseye-river","Bird’s-eye from the river side · rooftop field, Hanging Flume and neighbors","hero","Independent Lot L concept · December 2026 · illustrative view"),
   photo("shandoka-mahoney","Mahoney Drive · arrival and vehicle access","public",sOur+" · p. 26","parking"),
   photo("shandoka-black-bear","Black Bear Road · existing sheds","public",sOur+" · p. 27"),
   photo("shandoka-river","River frontage · Hanging Flume and existing trail","public",sOur+" · p. 28"),
   photo("shandoka-river-sept","River trail and Hanging Flume · September sun at 1 pm, looking southwest","sun",sOur+" · building shadows are illustrative"),
   photo("shandoka-river-dec","River trail and Hanging Flume · December sun at 1 pm, looking southwest","sun",sOur+" · building shadows are illustrative"),
   photo("shandoka-under-flume","River trail · inset upper brace connections","architecture",sOur+" · p. 29","engineering"),
   photo("shandoka-brackets","Hanging Flume · timber and steel brackets","architecture",sOur+" · p. 31","engineering"),
   photo("shandoka-field","Community recreation · natural-grass field","public",sOur+" · p. 33"),
   photo("shandoka-survey","Survey overlay · footprint and utilities","plans",sOur+" · p. 6","parking",true),
   photo("shandoka-parking","Lower parking plan · 204 marked positions","plans",sOur+" · p. 9","parking",true),
   photo("shandoka-upper","Upper parking plan · 186 marked positions","plans",sOur+" · p. 10","parking",true),
   photo("shandoka-lower-columns","Lower parking · aligned columns","plans",sOur+" · p. 11","engineering",true),
   photo("shandoka-upper-columns","Upper parking · aligned columns","plans",sOur+" · p. 12","engineering",true),
   photo("shandoka-section-closeup","Close-up section · two parking floors and the rooftop park, with trucks, cars and people for scale","elevations",sOur+" · section from p. 14 · vehicles and people added for scale","engineering",true),
   photo("shandoka-section","South wall and retained utility strip section","elevations",sOur+" · p. 14","engineering",true),
   photo("shandoka-brace-section","Flume supports · inset nodes and paired posts","elevations",sOur+" · p. 17","engineering",true),
   photo("shandoka-river-elevation","River and Black Bear elevations","elevations",sOur+" · p. 19","housing",true),
   photo("shandoka-street-elevation","Mahoney Drive and Shandoka elevations","elevations",sOur+" · p. 20","housing",true),
   photo("shandoka-ramp-profiles","East access · vehicle ramp profiles","elevations",sOur+" · p. 21","parking",true),
  ],
  town:[
   photo("town-lotl-lt-render-3","Town Design – Render by Livable Telluride · View 3 · Mahoney Drive frontage, looking west","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-4","Town Design – Render by Livable Telluride · View 4 · Black Bear Road / Mahoney corner, looking northwest","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-5","Town Design – Render by Livable Telluride · View 5 · Black Bear Road frontage, looking northeast","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-5-sun","Town Design – Render by Livable Telluride · View 5 · estimated sunlight study, 3:40 PM on December 20 · Black Bear Road frontage, looking northeast","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · sunlight and shadow are an estimate for 3:40 PM on Dec. 20, not a surveyed or engineered shadow study · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-6","Town Design – Render by Livable Telluride · Mahoney Drive bridge approach, looking southwest","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-6-dec","Town Design – Render by Livable Telluride · December sun at 1 pm · Mahoney Drive bridge approach, looking southwest","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · Dec. 20 at 1 pm; building shadows are illustrative and mountain shading is not verified · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-river-sept","Town Design – Render by Livable Telluride · river trail and river housing · September sun at 1 pm, looking southwest","sun","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design · building shadows are illustrative"),
   photo("town-lotl-lt-river-dec","Town Design – Render by Livable Telluride · river trail and river housing · December sun at 1 pm, looking southwest","sun","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design · building shadows are illustrative"),
   photo("town-lotl-lt-render-7","Town Design – Render by Livable Telluride · View 6 · September sun at 1 pm · walk between the garage and the river housing, looking west","sun","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · Sept. 30 at about 1 pm; building shadows are illustrative and mountain shading is left out · camera location approximate · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-7-dec","Town Design – Render by Livable Telluride · View 6 · December sun at 1 pm · walk between the garage and the river housing, looking west","sun","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · Dec. 20 at 1 pm; building shadows are illustrative and mountain shading is left out · camera location approximate · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-overview","Town Design – Render by Livable Telluride · Southwest aerial from the river","hero","Independent illustration by Livable Telluride based on the December 2026 Town proposal"),
   photo("town-lotl-lt-detail-river-trail","Town Design – Render by Livable Telluride · river-side housing along the river trail","architecture","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-detail-river-housing","Town Design – Render by Livable Telluride · river-side housing seen across the San Miguel River","architecture","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   ...[
    [167,"Building 1 · east and west elevations"],[168,"Building 1 · north and south elevations"],[169,"Building 2 · elevations"],[170,"Building 3 · elevations"],[171,"Building 4 · elevations"],[172,"Site and building height plan"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,n===172?"plans":"elevations",sTown+" · p. "+n,"housing",true)),
   photo("town-lotl-site-plan","Illustrative site plan","plans",sTown+" · Exhibit D, sheet L0-02","housing",true),
   photo("town-lotl-plan-above","Above-grade plan · buildings and site coverage","plans",sTown+" · Exhibit D, sheet PZ-01","parking",true),
   photo("town-lotl-plan-below","Below-grade garage plan · site coverage","plans",sTown+" · Exhibit D, sheet PZ-02","parking",true),
  ]
 }
};
