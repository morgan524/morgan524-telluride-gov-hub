// Image catalogue. Captions retain the source view or sheet designation.
// Independent photographs are concept visualizations; Town imagery is reproduced
// from the applicant's published May HARC and December Preliminary PUD exhibits.
const viewGroups=[
 ["featured","Featured views"],["massing","Massing & scale"],["public","Public spaces"],["architecture","Design details"],["plans","Site & floor plans"],["elevations","Elevations & sections"]
];
function photo(file,title,category,credit,topic="housing",sheet=false){return {file,title,category,credit,topic,sheet}}
const cOur="Independent Carhenge concept · December 20, 2026";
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
  hero:["carhenge-aerial-v2","town-lt-render-aerial"],
  featured:{our:["carhenge-aerial-v2","carhenge-promenade","carhenge-south-court-sept","carhenge-east-end"],town:["town-carhenge-aerial-dec-2","town-carhenge-bridge"]},
  our:[
   photo("carhenge-north-arrival","View 1 · North arrival from Tomboy Bridge, looking south","public",cOur+" · illustrative render","parking"),
   photo("carhenge-promenade","View 2 · Main promenade, looking south","public",cOur+" · illustrative render"),
   photo("carhenge-walkway","View 3 · Middle / East garden walk, looking south","public",cOur+" · illustrative render"),
   photo("carhenge-aerial-v2","Aerial neighborhood view","hero",cOur+" · illustrative render"),
   photo("carhenge-aerial-line","Aerial line drawing · whole site in its surroundings, same viewpoint as the Town’s aerial","massing","Independent Carhenge concept · line drawing · earlier study; building details since revised in the December 20, 2026 application"),
   photo("carhenge-model-from-town","3D model · whole site from the town side, in its surroundings","massing","Independent Carhenge concept · view of the December 20, 2026 coordinated 3D model · neighboring buildings shown in white"),
   photo("carhenge-model-color-river","3D model · whole site from above the river","massing","Independent Carhenge concept · color view of the December 20, 2026 coordinated 3D model · neighboring buildings shown as plain blocks"),
   photo("carhenge-model-color-hillside","3D model · whole site from above the hillside, looking toward town","massing","Independent Carhenge concept · color view of the December 20, 2026 coordinated 3D model · neighboring buildings shown as plain blocks"),
   photo("carhenge-chair-real","View 5 · Chair 7 pedestrian connection, looking east","public",cOur+" · illustrative render","parking"),
   photo("carhenge-modular-hybrid","Hybrid modular construction · factory-built 13 × 27 ft modules with a panelized 6 ft field bay at the gables","architecture","Livable Telluride · hybrid modular study, December 21, 2026 · nominal areas; feasibility, transport, rated joints and support require engineering","housing",true),
   photo("carhenge-site-materials","Site materials character · paving, stone, timber, railings, siding, roofing and planting","architecture",cOur+" · illustrative material palette, subject to final selection","housing",true),
   photo("carhenge-east-end","View 6 · Chair 7 elevated approach, looking east","public",cOur+" · illustrative render","parking"),
   photo("carhenge-south-court-sept","View 7 · September sun at 1 pm · South courtyard, looking east","public",cOur+" · illustrative render · Sept. 30 at 1 pm, solar elevation about 49.6°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-south-court-dec","View 7 · December sun at 1 pm · South courtyard, looking east","public",cOur+" · illustrative render · Dec. 20 at 1 pm, solar elevation about 27.5°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-garden-north-sept","View 8 · September sun at 1 pm · Middle / East garden walk, looking north","public",cOur+" · illustrative render · Sept. 30 at 1 pm, solar elevation about 49.6°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-garden-north-dec","View 8 · December sun at 1 pm · Middle / East garden walk, looking north","public",cOur+" · illustrative render · Dec. 20 at 1 pm, solar elevation about 27.5°; building shadows are illustrative · camera location approximate"),
   photo("carhenge-render-locations","Where each numbered view is taken from","public",cOur+" · view-location key on landscape plan L-101 · approximate positions","parking",true),
   photo("carhenge-plan","Proposed site · six residential buildings","plans",cOur+" · C-03.1","parking",true),
   photo("carhenge-landscape","Landscape and raised entrances","plans",cOur+" · L-101R","parking",true),
   photo("carhenge-parking","Lower parking layout","plans",cOur+" · P-62.4B · parking test fit","parking",true),
   photo("carhenge-plan-west","West · raised dwelling level","plans",cOur+" · A-101R","housing",true),
   photo("carhenge-plan-middle","Middle · raised dwelling level, stairs and exits","plans",cOur+" · LS-03","housing",true),
   photo("carhenge-plan-east","East · raised dwelling level, stairs and exits","plans",cOur+" · LS-04","housing",true),
   photo("carhenge-plan-south","South wings · coordinated floor plans","plans",cOur+" · A-108AR","housing",true),
   photo("carhenge-elev-west","West · long elevations","elevations",cOur+" · A-301R","housing",true),
   photo("carhenge-elev-west-ends","West · end elevations","elevations",cOur+" · A-304WR","housing",true),
   photo("carhenge-elev-middle","Middle · exterior elevations","elevations",cOur+" · A-203R","housing",true),
   photo("carhenge-elev-east","East · exterior elevations","elevations",cOur+" · A-204R","housing",true),
   photo("carhenge-south-elevations","South · courtyard elevations","elevations",cOur+" · A-311R","housing",true),
   photo("carhenge-hillside-elevations","South · uphill and end elevations","elevations",cOur+" · A-312R","housing",true),
   photo("carhenge-gable-section","South hillside · gabled bay sections","elevations",cOur+" · A-109AR","housing",true),
   photo("carhenge-section","Building section · landscaped garage edge","elevations",cOur+" · P-63.1R","parking",true),
   photo("carhenge-gable-detail","Typical gable and private porch","architecture",cOur+" · A-313R","housing",true)
  ],
  town:[
   photo("town-lt-render-aerial","Town Design – Render by Livable Telluride · aerial view · whole site from above the river, looking south","massing","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s footprints and elevations · not a Town render or a surveyed camera match"),
   photo("town-carhenge-model-river-v3","Town Design – Render by Livable Telluride · aerial along the river from the bridge end, independent massing model","massing","Created by Livable Telluride · independent massing model of the Town’s Dec. 16, 2026 HARC filing, built from its footprints and elevation heights · not a Town exhibit · roofs and windows simplified, heights approximate · neighboring buildings shown in white"),
   photo("town-carhenge-model-above-v3","Town Design – Render by Livable Telluride · whole site from above the hillside, independent massing model","massing","Created by Livable Telluride · independent massing model of the Town’s Dec. 16, 2026 HARC filing, built from its footprints and elevation heights · not a Town exhibit · roofs and windows simplified, heights approximate · neighboring buildings shown in white"),
   photo("town-lt-render-7","Town Design – Render by Livable Telluride · View 7 · Southwest approach from the ski-area side, looking northeast","massing","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-carhenge-plaza","Community plaza and park","public",cTown+" · p. 17"),
   photo("town-lt-render-1","Town Design – Render by Livable Telluride · View 1 · D2 interior residential court, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · not a Town render or a surveyed camera match"),
   photo("town-lt-render-2","Town Design – Render by Livable Telluride · View 2 · E3 / E4 hillside passage, looking south, uphill","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · not a Town render or a surveyed camera match"),
   photo("town-lt-render-3","Town Design – Render by Livable Telluride · View 3 · D1 / D2 central green corridor, looking south","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · not a Town render or a surveyed camera match"),
   photo("town-lt-render-4","Town Design – Render by Livable Telluride · View 4 · E2 interior residential court, looking west-southwest","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · not a Town render or a surveyed camera match"),
   photo("town-carhenge-evolution","Town design evolution · Sep. 2025 vs. May 2026","public",cTown+" · p. 19; earlier views shown for historical context","housing",true),
   photo("town-lt-render-6","Town Design – Render by Livable Telluride · View 6 · September sun at 1 pm · B / C and D1 / D2 access drive, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · Sept. 30 at 1 pm, solar elevation about 49.6°; building shadows are illustrative · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-lt-render-6-dec","Town Design – Render by Livable Telluride · View 6 · December sun at 1 pm · B / C and D1 / D2 access drive, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s elevations · Dec. 20 at 1 pm, solar elevation about 27.5°; building shadows are illustrative · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-lt-render-8","Town Design – Render by Livable Telluride · View 8 · D2 courtyard, December sun at 1 pm, looking east","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s HARC drawings · Dec. 20 at 1 pm, solar elevation 27.5°; building shadows are illustrative · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-lt-render-9","Town Design – Render by Livable Telluride · View 9 · September sun at 1 pm · E1 court, looking toward E2","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s HARC drawings · Sept. 30 at 1 pm, solar elevation about 49.6°; building shadows are illustrative · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-lt-render-9-dec","Town Design – Render by Livable Telluride · View 9 · December sun at 1 pm · E1 court, looking toward E2","public","Livable Telluride render of the Town’s Dec. 16, 2026 design · illustrative, based on the applicant’s HARC drawings · Dec. 20 at 1 pm, solar elevation about 27.5°; building shadows are illustrative · camera location approximate · not a Town render or a surveyed camera match"),
   photo("town-carhenge-river","Across the San Miguel River","public",cTown+" · p. 18"),
   photo("town-carhenge-aerial-dec-2","Town aerial view · whole project, December 2026 design","massing",cTownDec+" · p. 39","housing",true),
   photo("town-carhenge-bridge","View from Tomboy Bridge · May 2026 design","public",cTown+" · p. 16","parking"),
   photo("town-carhenge-dec-102","Site plan · December 2026 design","plans",cTownPkt+" · packet p. 102","housing",true),
   photo("town-carhenge-dec-240","Floor plans · Buildings A, B and C","plans",cTownPkt+" · packet p. 240","housing",true),
   photo("town-carhenge-dec-171","Floor plans · Buildings D1 and D2","plans",cTownPkt+" · packet p. 171","housing",true),
   photo("town-carhenge-dec-096","Floor plans · Buildings E1 to E4, basement and lower levels","plans",cTownPkt+" · packet p. 96","housing",true),
   photo("town-carhenge-dec-097","Floor plans · Buildings E1 to E4, upper levels and roof","plans",cTownPkt+" · packet p. 97","housing",true),
   photo("town-carhenge-plan","Proposed site plan · May 2026 design","plans",cTown+" · Exhibit C, p. 8","housing",true),
   photo("town-carhenge-section","Site section · building heights","elevations",cTown+" · p. 12","housing",true),
   photo("town-carhenge-dec-127","Combined elevations · Buildings A, B and C from the north (river side)","elevations",cTownPkt+" · packet p. 127","housing",true),
   photo("town-carhenge-dec-128","Combined elevations · Buildings A, B and C from the south","elevations",cTownPkt+" · packet p. 128","housing",true),
   photo("town-carhenge-dec-126","Combined elevations · Building A from the east","elevations",cTownPkt+" · packet p. 126","housing",true),
   photo("town-carhenge-dec-129","Combined elevations · Buildings B, D1 and E1 from the west","elevations",cTownPkt+" · packet p. 129","housing",true),
   photo("town-carhenge-dec-130","Combined elevations · Buildings E3, D2 and C from the east","elevations",cTownPkt+" · packet p. 130","housing",true),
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
   photo("town-carhenge-modular-plan","Building D unit plans, Levels 1 and 3 · what the filed layouts mean for modular construction","architecture","Town of Telluride, Dec. 16, 2026 HARC agenda packet, Exhibit C, Building D, p. 171 (plan excerpts) · markers and notes added by Livable Telluride · conceptual comparison; modular feasibility requires verification","housing",true),
   photo("town-carhenge-site-materials","Site material references","architecture",cTown+" · p. 10; precedent imagery","housing",true),
   photo("town-carhenge-floors","Architectural floor plans · five levels and roof","plans",cTown+" · p. 15","parking",true)
  ]
 },
 shandoka:{
  headline:"Shandoka Lot L comparison",
  kicker:"Mahoney Drive · Black Bear Road",
  intro:"Compare a shallow parking structure topped by a neighborhood park with the Town’s larger parking and housing complex.",
  hero:["shandoka-birdseye-river","town-lotl-188"],
  featured:{our:["shandoka-mahoney","shandoka-black-bear","shandoka-river","shandoka-field"],town:["town-lotl-lt-render-3","town-lotl-lt-render-5","town-lotl-lt-render-6","town-lotl-188"]},
  our:[
   photo("shandoka-birdseye-river","Bird’s-eye from the river side · rooftop field, Hanging Flume and neighbors","massing","Independent Lot L concept · December 2026 · illustrative view"),
   photo("shandoka-aerial","Aerial · rooftop field and existing neighborhood","massing",sOur+" · photo-informed visualization"),
   photo("shandoka-birdseye-east","Bird’s-eye along the river · pavilion, Hanging Flume and upper parking","massing","Independent Lot L concept · December 2026 · illustrative view"),
   photo("shandoka-birdseye-turnaround","Bird’s-eye from the turnaround side · sheds, field and river beyond","massing","Independent Lot L concept · December 2026 · illustrative view"),
   photo("shandoka-mahoney","Mahoney Drive · arrival and vehicle access","public",sOur+" · p. 26","parking"),
   photo("shandoka-black-bear","Black Bear Road · existing sheds","public",sOur+" · p. 27"),
   photo("shandoka-river","River frontage · Hanging Flume and existing trail","public",sOur+" · p. 28"),
   photo("shandoka-under-flume","River trail · inset upper brace connections","architecture",sOur+" · p. 29","engineering"),
   photo("shandoka-brackets","Hanging Flume · timber and steel brackets","architecture",sOur+" · p. 31","engineering"),
   photo("shandoka-pavilion","Rooftop pavilion and two restrooms","public",sOur+" · p. 32"),
   photo("shandoka-field","Community recreation · natural-grass field","public",sOur+" · p. 33"),
   photo("shandoka-roof","Roof landscape plan · centered field and gardens","public",sOur+" · p. 13","housing",true),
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
   photo("shandoka-landscape-edge","Black Bear Road · foundation-sensitive landscape","architecture",sOur+" · p. 8","housing",true)
  ],
  town:[
   photo("town-lotl-lt-render-1","Town Design – Render by Livable Telluride · View 1 · aerial from Black Bear / Mahoney, looking northwest","massing","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-2","Town Design – Render by Livable Telluride · View 2 · aerial from the turnaround side, looking northeast","massing","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-3","Town Design – Render by Livable Telluride · View 3 · Mahoney Drive frontage, looking west","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-4","Town Design – Render by Livable Telluride · View 4 · Black Bear Road / Mahoney corner, looking northwest","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-5","Town Design – Render by Livable Telluride · View 5 · Black Bear Road frontage, looking northeast","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-5-sun","Town Design – Render by Livable Telluride · View 5 · estimated sunlight study, 3:40 PM on December 20 · Black Bear Road frontage, looking northeast","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · sunlight and shadow are an estimate for 3:40 PM on Dec. 20, not a surveyed or engineered shadow study · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-6","Town Design – Render by Livable Telluride · View 6 · Mahoney Drive bridge approach, looking southwest","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-7","Town Design – Render by Livable Telluride · View 7 · September sun at 1 pm · walk between the garage and the river housing, looking west","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · Sept. 30 at about 1 pm; building shadows are illustrative and mountain shading is left out · camera location approximate · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-7-dec","Town Design – Render by Livable Telluride · View 7 · December sun at 1 pm · walk between the garage and the river housing, looking west","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · Dec. 20 at 1 pm; building shadows are illustrative and mountain shading is left out · camera location approximate · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-8","Town Design – Render by Livable Telluride · View 8 · West courtyard from Black Bear Road, looking north","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · camera location approximate · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-render-locations","Town Design – Render by Livable Telluride · where each view is taken from","public","Created by Livable Telluride · camera positions shown on a top-down view of our independent 3D model of the Town’s Dec. 17, 2026 design · not a Town drawing","housing",true),
   ...[
    [188,"Bird’s-eye looking southwest"],[191,"Bird’s-eye · southeast corner"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,"massing",sTown+" · p. "+n)),
   photo("town-lotl-lt-detail-playground","Town Design – Render by Livable Telluride · housing beside the play area, with ground-floor glazing and wood and dark siding","architecture","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-detail-river-trail","Town Design – Render by Livable Telluride · river-side housing along the river trail","architecture","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   photo("town-lotl-lt-detail-river-housing","Town Design – Render by Livable Telluride · river-side housing seen across the San Miguel River","architecture","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   ...[
    [182,"Building 4 · looking northwest"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,"architecture",sTown+" · p. "+n)),
   photo("town-lotl-lt-render-green","Town Design – Render by Livable Telluride · interior green and pedestrian walk between the buildings","public","Created by Livable Telluride · render of the Town’s Dec. 17, 2026 design, based on the applicant’s exhibits · illustrative, not a Town render or a surveyed camera match"),
   ...[
    [167,"Building 1 · east and west elevations"],[168,"Building 1 · north and south elevations"],[169,"Building 2 · elevations"],[170,"Building 3 · elevations"],[171,"Building 4 · elevations"],[172,"Site and building height plan"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,n===172?"plans":"elevations",sTown+" · p. "+n,"housing",true)),
   photo("town-lotl-site-plan","Illustrative site plan","plans",sTown+" · Exhibit D, sheet L0-02","housing",true),
   photo("town-lotl-plan-above","Above-grade plan · buildings and site coverage","plans",sTown+" · Exhibit D, sheet PZ-01","parking",true),
   photo("town-lotl-plan-below","Below-grade garage plan · site coverage","plans",sTown+" · Exhibit D, sheet PZ-02","parking",true),
  ]
 }
};
