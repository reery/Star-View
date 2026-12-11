import { wiki, type GlossaryArticle } from './glossary-index'
import { telescopeMounts } from './glossary-schematics'

const build = { id: 'telescope', variant: 'build' } as const
const eyepiece = { id: 'telescope' } as const

export const glossaryArticles: Readonly<Record<string, GlossaryArticle>> = {
  telescope: {
    source: wiki('Telescope'), also: ['Galileo_Galilei', 'Newtonian_telescope'],
    details: 'Your pupil is at most about 7 mm wide, so it catches very little light, and your eye cannot magnify. A telescope solves both problems. Its main lens or mirror collects light over a far wider opening and brings it to a focus, where it forms a small, bright image. An eyepiece then magnifies that image for your eye.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'Three ways to build one', text: 'A refractor bends light with a lens, a reflector bounces it off a curved mirror, and a catadioptric telescope combines mirrors with a corrector lens. Each trades price, size, sharpness and upkeep differently. No design is best at everything, which is why all three are still made.' },
      { title: 'From spyglass to space', text: 'Telescopes appeared in the Netherlands in 1608. A year later Galileo turned one to the sky, and by 1610 he had found the four large moons of Jupiter and the phases of Venus. Isaac Newton built the first practical reflector in 1668.' },
      { title: 'What it cannot do', text: 'A telescope never makes a nebula brighter than it looks without one; it only makes it bigger. Most faint objects show little or no color, because the eye sees in grey in dim light. Photos taken with long exposures show far more than any view through an eyepiece.' },
    ],
    deeper: 'Two numbers describe a telescope: its aperture, the width of the main lens or mirror, and its focal length. Aperture sets the light gathered, (D ÷ 7 mm)² times the eye’s, and the finest detail, about 116″ ÷ D in millimetres. Focal length and the eyepiece together set the magnification. A 130 mm telescope with a 650 mm focal length is written 130/650 or 130 mm f/5.',
    related: ['refractor', 'reflector', 'catadioptric', 'aperture', 'eyepiece', 'telescope-mount', 'binoculars', 'observing-gear'],
  },
  refractor: {
    source: wiki('Refracting_telescope'), also: ['Chromatic_aberration', 'Yerkes_Observatory'],
    details: 'The oldest design: a lens at the front bends starlight to a focus at the back of the tube. The tube is sealed, so no air currents form inside and dust stays out, and the lens rarely needs adjusting. That makes refractors sharp, steady and nearly free of upkeep, and a favorite for the Moon, planets, double stars and travel.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'The rainbow problem', text: 'A lens bends blue light a little more than red, so not all colors come to a focus at the same point. A single lens leaves colored fringes around bright stars, called chromatic aberration. Achromatic lenses pair two kinds of glass and leave a faint violet halo; apochromatic lenses, often sold as APO or ED, use special glass and nearly remove it, at a much higher price.' },
      { title: 'Why they stay small', text: 'A lens must be flawless all the way through and can be held only at its edge, so a large one sags under its own weight and costs a great deal. The largest refractor used for research, at Yerkes Observatory, has a lens 102 cm wide and was completed in 1897. For the same aperture, a good refractor costs far more than a reflector.' },
    ],
    deeper: 'Refractors for amateurs usually range from 60 to 150 mm in aperture, at focal ratios from about f/5 to f/15. An achromat needs a slow focal ratio to keep its color fringes small, while an apochromat can be fast. The eyepiece sits at the bottom end of the tube, so looking high in the sky calls for a star diagonal.',
    related: ['telescope', 'reflector', 'catadioptric', 'star-diagonal', 'focal-ratio', 'aperture'],
  },
  reflector: {
    source: wiki('Reflecting_telescope'), also: ['Newtonian_telescope', 'Dobsonian_telescope'],
    details: 'A curved mirror at the bottom of the tube gathers the light and sends it back up to a focus. A mirror reflects every color the same way, so there are no color fringes, and it can be supported from behind, so it can be made large. In Isaac Newton’s design, still the most common, a small flat mirror near the top sends the light out of the side of the tube to the eyepiece.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'The most light for the money', text: 'Only the front surface of a mirror needs a precise shape, so large mirrors are much cheaper to make than large lenses. That is why all of today’s large research telescopes are reflectors. In 1965 John Dobson popularized a plain wooden rocking box to hold them, and his Dobsonian design put large apertures within reach of beginners.' },
      { title: 'The price of a mirror', text: 'The tube is open, so a large mirror needs half an hour or more to cool to the night air; until then, warm air rising off it blurs the view. The mirrors can shift out of line and need collimation from time to time. The small mirror and its supports sit in the path of the light, blocking a little of it and adding four faint spikes to bright stars.' },
    ],
    deeper: 'A Newtonian’s main mirror is a paraboloid. Fast ones, around f/4 to f/5, show coma: stars near the edge of the view look like tiny comets. The small mirror usually blocks 20–30% of the aperture’s width, which costs about 4–9% of the light and a little contrast.',
    related: ['telescope', 'refractor', 'catadioptric', 'collimation', 'telescope-mount', 'focal-ratio'],
  },
  catadioptric: {
    source: wiki('Catadioptric_system'), also: ['Schmidt–Cassegrain_telescope', 'Maksutov_telescope'],
    details: 'A catadioptric telescope gathers the light with a mirror and adds a thin lens at the front, called a corrector, to cancel the mirror’s flaws. In the popular Schmidt–Cassegrain and Maksutov–Cassegrain designs, a second mirror sends the light back through a hole in the main mirror. A focal length of 2 metres fits into a tube about 45 cm long.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'Why fold the light', text: 'A short, closed tube is easy to carry and sits on a small mount that can track the sky under computer control. The long focal length gives high magnification with ordinary eyepieces, which suits the Moon, planets and double stars. These telescopes are a common choice for anyone who has to carry their gear down stairs or into a car.' },
      { title: 'What it costs', text: 'The slow focal ratio, usually f/10 or more, gives a narrow field of view, so large objects such as the Pleiades or the Andromeda Galaxy do not fit. The glass corrector gathers dew on cold nights, and the closed tube takes a while to cool. The small mirror blocks more of the light than in most reflectors, which softens contrast slightly.' },
    ],
    deeper: 'Bernhard Schmidt invented his corrector plate for a wide-field camera in 1930. Schmidt–Cassegrains are usually f/10, Maksutovs often f/12 to f/15. Focusing usually moves the main mirror itself, which can make the image jump slightly when you change direction.',
    related: ['telescope', 'reflector', 'refractor', 'focal-ratio', 'field-of-view', 'telescope-mount'],
  },
  aperture: {
    source: wiki('Aperture'), also: ['Optical_telescope'],
    details: 'Aperture is the single most important number of a telescope. The light it collects grows with the area of its opening, so twice the aperture gathers four times the light. A 130 mm telescope collects about 345 times as much light as a dark-adapted eye, enough to show stars more than six magnitudes fainter.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'Sharper as well as brighter', text: 'Light spreads slightly as it passes through any opening, so even a perfect telescope turns each star into a tiny disc. A wider opening makes a smaller disc and shows finer detail: a 100 mm telescope can split two stars about 1.2 arcseconds apart, and a 200 mm one stars half as far apart.' },
      { title: 'The drawbacks of size', text: 'Bigger means heavier, bulkier, slower to cool and more expensive, and a telescope too awkward to carry outside gets used less. On most nights, once a telescope is wider than about 150 mm, the unsteady air rather than its aperture limits the finest detail, though more aperture still shows fainter objects. Observers like to say that the best telescope is the one you actually use.' },
    ],
    deeper: 'Light gathered compared with the eye: (D ÷ 7 mm)². The faintest visible star gets fainter by 5 log₁₀(D ÷ 7 mm) magnitudes. Dawes’ limit: 116″ ÷ D, with D in millimetres. Aperture is given in millimetres or inches; 8 inches is 203 mm.',
    related: ['telescope', 'resolving-power', 'limiting-magnitude', 'exit-pupil', 'focal-ratio', 'seeing'],
  },
  'focal-length': {
    source: wiki('Focal_length'), also: ['Aerial_telescope'],
    details: 'A lens or curved mirror brings the light of a distant star to a point. The distance from the lens or mirror to that point is its focal length. There it forms a small image of the sky, and the longer the focal length, the larger the image: a 650 mm telescope makes an image of the Moon about 6 mm wide, a 2,000 mm telescope one about 18 mm wide.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'Why it matters', text: 'The telescope’s focal length divided by the eyepiece’s gives the magnification. A long focal length therefore suits the Moon and planets, which need high magnification, and a short one suits the wide star fields of the Milky Way. Eyepieces have focal lengths too, printed on them in millimetres.' },
      { title: 'Long tubes and narrow views', text: 'A long focal length used to mean a long tube: some telescopes of the 17th century were over 40 metres long and hung from masts. Today mirrors fold the light into a short tube, or a Barlow lens stretches it. Either way, the cost is a narrower field of view, so a telescope with a long focal length cannot show a large nebula whole.' },
    ],
    deeper: 'The image at the focus is the focal length times the angle in radians wide; the full Moon, 0.52° across, makes an image about one 110th of the focal length wide. Magnification = telescope focal length ÷ eyepiece focal length. A Barlow lens multiplies the effective focal length by 2 or 3.',
    related: ['focal-ratio', 'magnification', 'eyepiece', 'barlow-lens', 'field-of-view', 'apparent-size'],
  },
  'focal-ratio': {
    source: wiki('F-number'),
    details: 'The focal ratio is the focal length divided by the aperture. A 150 mm telescope with a 750 mm focal length is f/5, and a 203 mm one with a 2,032 mm focal length is f/10. It describes the shape of the light cone: a low number means short and wide, a high one long and narrow.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'Fast and slow', text: 'The terms come from photography. A camera at f/5 collects light on each part of its image four times as fast as at f/10, so its exposures are shorter. For the eye it works differently: at the same magnification, the same aperture shows a nebula equally bright at any focal ratio.' },
      { title: 'Choosing one', text: 'Fast telescopes, around f/4 to f/6, give wide views at low magnification in a short tube, but they need better eyepieces and more careful collimation, and stars at the edge of the view can blur. Slow ones, from f/8, forgive simple eyepieces and reach high magnification easily, but cannot show very wide fields.' },
    ],
    deeper: 'N = f ÷ D. Exit pupil = eyepiece focal length ÷ N, so a 25 mm eyepiece gives a 5 mm beam on an f/5 telescope and a 2.5 mm one on an f/10 telescope. Telescopes for the eye are seldom faster than about f/3.',
    related: ['focal-length', 'aperture', 'exit-pupil', 'reflector', 'catadioptric', 'collimation'],
  },
  eyepiece: {
    source: wiki('Eyepiece'), also: ['Simon_Plössl'],
    details: 'The telescope forms a tiny image near the back of its tube, and the eyepiece is a magnifying glass for that image. Changing the eyepiece changes the magnification, so most observers own three or four: a long focal length for wide views, a short one for the Moon and planets.',
    interactive: eyepiece,
    tools: ['telescope'],
    sections: [
      { title: 'Reading an eyepiece', text: 'Each eyepiece is labelled with its focal length in millimetres; a smaller number gives more magnification. Its apparent field, from about 40° in simple designs to 100° in the widest, sets how wide the circle of view looks. The barrel that slides into the telescope is 1.25 inches (31.75 mm) or 2 inches wide.' },
      { title: 'Trade-offs', text: 'Short focal lengths often bring the lens uncomfortably close to your eye. The distance at which the whole view is visible, the eye relief, ranges from about 2 to 20 mm, and people who keep their glasses on need about 15 mm or more. Eyepieces with very wide fields are heavy and can cost as much as a small telescope, while the simple ones that come with a beginner’s telescope often blur the edges of the view.' },
    ],
    deeper: 'Magnification = telescope focal length ÷ eyepiece focal length. True field ≈ apparent field ÷ magnification. Simon Plössl’s design of 1860, four lenses in two pairs, is still sold widely with a field of about 50°; modern ultra-wide designs use six to eight lenses.',
    related: ['magnification', 'barlow-lens', 'field-of-view', 'exit-pupil', 'focal-length'],
  },
  'barlow-lens': {
    source: wiki('Barlow_lens'),
    details: 'A Barlow lens is a diverging lens in a short tube that goes in front of the eyepiece. It widens the cone of light so that the telescope acts as if its focal length were 2 or 3 times longer, and every eyepiece then magnifies 2 or 3 times as much. It is named after the English mathematician Peter Barlow.',
    interactive: eyepiece,
    tools: ['telescope'],
    sections: [
      { title: 'Why use one', text: 'It doubles an eyepiece collection for the price of one more part: a 25 mm and a 10 mm eyepiece with a 2× Barlow give four magnifications. It also keeps the comfortable eye relief of a longer eyepiece, instead of pressing your eye against the tiny lens of a short one.' },
      { title: 'Drawbacks', text: 'Its lenses add more glass surfaces, which cost a little light and contrast, and a poor one adds color fringes. It narrows the field of view as much as it raises the magnification. On a telescope that already has a long focal length, it easily pushes past the highest useful magnification.' },
    ],
    deeper: 'Effective focal length = telescope focal length × Barlow factor. The factor grows with the distance between the Barlow and the eyepiece, so an extension tube raises it. A focal reducer, a converging lens, does the opposite and shortens the focal length for a wider view.',
    related: ['eyepiece', 'magnification', 'focal-length', 'field-of-view'],
  },
  magnification: {
    source: wiki('Magnification'), also: ['Optical_telescope'],
    details: 'Magnification is the telescope’s focal length divided by the eyepiece’s. A 650 mm telescope with a 25 mm eyepiece magnifies 26 times, written 26×; with a 6 mm eyepiece, about 108×. Changing the eyepiece is all it takes to change it.',
    interactive: eyepiece,
    tools: ['telescope'],
    sections: [
      { title: 'More is not better', text: 'Magnification enlarges the blur along with the detail. Beyond about twice the aperture in millimetres, 260× for a 130 mm telescope, nothing new appears, and on most nights the air sets an even lower limit. A box promising 600× from a small telescope advertises an empty number.' },
      { title: 'Too little has a cost too', text: 'The lowest useful magnification is the aperture in millimetres divided by 7, about 19× for a 130 mm telescope. Below that, the beam leaving the eyepiece is wider than your pupil, and part of the light the telescope gathered is lost. Most observing happens at low and medium magnification, where objects are easier to find and the view is brighter and steadier.' },
    ],
    deeper: 'M = telescope focal length ÷ eyepiece focal length = aperture ÷ exit pupil. Useful range: D ÷ 7 to about 2D, with D in millimetres. Each doubling of magnification spreads a nebula’s light over four times the area, so it looks four times dimmer.',
    related: ['eyepiece', 'exit-pupil', 'field-of-view', 'barlow-lens', 'seeing', 'resolving-power'],
  },
  'field-of-view': {
    source: wiki('Field_of_view'),
    details: 'Two numbers describe it. The apparent field is how wide the circle of view looks to your eye, a property of the eyepiece: about 50° in a common one, up to 100° in the widest. The true field is how much sky fits inside it, the apparent field divided by the magnification.',
    interactive: eyepiece,
    tools: ['telescope'],
    sections: [
      { title: 'Why it matters', text: 'Finding objects is far easier in a wide field, and some are simply big: the Pleiades span about 2°, four full Moons. At 26×, a 52° eyepiece shows 2° of sky; at 200×, the same eyepiece shows about a quarter of a degree, half the Moon.' },
      { title: 'The narrow view drifts', text: 'The sky turns 15° an hour, so at high magnification a planet crosses a narrow field in about a minute unless the mount tracks it. Wider fields need heavier and more expensive eyepieces, and the width of the eyepiece barrel limits how much sky a telescope can show at once.' },
    ],
    deeper: 'True field ≈ apparent field ÷ magnification. More exactly, it is the eyepiece’s field stop divided by the telescope’s focal length, in radians. A 2-inch barrel allows a field stop of about 46 mm, so a 650 mm telescope can show at most about 4°.',
    related: ['eyepiece', 'magnification', 'focal-length', 'apparent-size', 'telescope-mount'],
  },
  'exit-pupil': {
    source: wiki('Exit_pupil'),
    details: 'Point a telescope at the daytime sky and look at the eyepiece from an arm’s length away: a small bright disc floats just behind it. That disc is the exit pupil, the beam that carries all the light the telescope gathered. Its width is the aperture divided by the magnification, and it decides how bright a nebula looks.',
    interactive: eyepiece,
    tools: ['telescope'],
    sections: [
      { title: 'Matching your eye', text: 'A dark-adapted pupil opens to about 7 mm in young adults and less with age, often 5–6 mm. A wider beam wastes light, so magnifications that give 5–7 mm are the lowest worth using, good for large, faint nebulae. A beam of 1–2 mm suits planets, and below about 0.5 mm the image only grows dimmer and blurrier.' },
      { title: 'Why nebulae never get brighter', text: 'How bright a nebula looks depends only on the beam’s width compared with your pupil. When the beam fills your pupil, a telescope shows a nebula as bright as your naked eye would, only larger. A 1 mm beam carries 1/49 of that brightness, so at high magnification faint glows fade into the sky.' },
    ],
    deeper: 'Exit pupil = aperture ÷ magnification = eyepiece focal length ÷ focal ratio. Surface brightness compared with the naked eye = (exit pupil ÷ eye pupil)², at most 1. Stars are points, so they keep the full light the aperture gathers. Binoculars marked 7×50 have an exit pupil of 50 ÷ 7, about 7 mm.',
    related: ['magnification', 'aperture', 'dark-adaptation', 'focal-ratio', 'binoculars'],
  },
  'resolving-power': {
    source: wiki('Angular_resolution'), also: ["Dawes'_limit", 'Airy_disk'],
    details: 'Light spreads slightly as it passes through any opening, so even a perfect telescope turns a star into a tiny disc ringed by faint circles, the Airy disk. Two stars closer together than about one disc’s width merge into one. A wider aperture makes smaller discs, so a larger telescope splits closer pairs and shows finer detail on planets.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'Dawes’ limit', text: 'In the 19th century the English astronomer William Rutter Dawes found, by testing many telescopes on double stars, that two equal stars can just be split at 116 arcseconds divided by the aperture in millimetres. A 100 mm telescope reaches about 1.2″, the width of a one-euro coin seen from 4 km.' },
      { title: 'The air usually wins', text: 'Turbulence in the air blurs stars by about 1–2″ on most nights, so telescopes wider than about 100–150 mm seldom reach their own limit from the ground. That is one reason the Hubble Space Telescope, whose 2.4 m mirror sits above the air, sees detail down to about 0.05″.' },
    ],
    deeper: 'Dawes’ limit: R = 116″ ÷ D, with D in millimetres. The Rayleigh criterion, 138″ ÷ D in green light, is a little stricter. Pairs where one star is much fainter are harder to split than either rule suggests. The Telescope and eyepiece tool combines the telescope’s and the air’s blur as √(telescope² + air²).',
    related: ['aperture', 'seeing', 'magnification', 'arcsecond', 'binary'],
  },
  seeing: {
    source: wiki('Astronomical_seeing'), also: ['Adaptive_optics'],
    details: 'Pockets of warmer and cooler air bend starlight by slightly different amounts. As they drift past, a star twinkles to the eye and boils and blurs in a telescope. Seeing measures how steady the air is, as the width of a blurred star in arcseconds: about 1″ on a good night, 2–3″ on a poor one.',
    tools: ['telescope'],
    sections: [
      { title: 'Why it matters', text: 'Seeing, not the telescope, usually sets the finest detail you can see on planets and double stars. Patient observers wait for steady moments, when fine detail snaps into view for a second or two. Planets twinkle less than stars because they are small discs, not points, so their shimmer partly averages out.' },
      { title: 'Clear is not the same as steady', text: 'The crisp, sparkling nights after a cold front often have poor seeing, while hazy, calm nights can be very steady: good for planets, bad for faint galaxies. Heat rising from roofs, roads and the telescope itself also spoils the view, so observers set up away from buildings and let the telescope cool.' },
    ],
    deeper: 'Seeing is quoted as the full width at half maximum of a star’s image. The best observatory sites, such as Mauna Kea and Cerro Paranal, often reach 0.5–0.8″. Adaptive optics on large telescopes measures the turbulence hundreds of times a second and bends a thin mirror to undo it.',
    related: ['resolving-power', 'magnification', 'aperture', 'light-pollution', 'arcsecond'],
  },
  'limiting-magnitude': {
    source: wiki('Limiting_magnitude'),
    details: 'The faintest star you can see depends on the sky and your eyes and, with a telescope, on its aperture. From a city you may see stars down to magnitude 4, from a truly dark site about 6. Each step of one magnitude is about 2.5 times fainter.',
    interactive: build,
    tools: ['telescope'],
    sections: [
      { title: 'What a telescope adds', text: 'A telescope gathers more light and pushes the limit fainter: by about 4.3 magnitudes for a 50 mm aperture, 6.3 for 130 mm and 7.9 for 270 mm. That turns the few thousand stars visible to the naked eye into millions.' },
      { title: 'Only a guide', text: 'Experience, averted vision, fully dark-adapted eyes and a higher magnification, which darkens the sky in the view, can add a magnitude or more. Light pollution, haze and a target low above the horizon take magnitudes away. Nebulae and galaxies are harder to see than stars of the same total magnitude, because their light is spread out.' },
    ],
    deeper: 'm_limit ≈ m_eye + 5 log₁₀(D ÷ 7 mm), where m_eye is the faintest star seen without a telescope; the Telescope and eyepiece tool uses this rule. Star View’s magnitude visibility guides put city skies near +4.5 and a dark site near +6.',
    related: ['apparent-magnitude', 'aperture', 'light-pollution', 'dark-adaptation', 'telescope'],
  },
  'light-pollution': {
    source: wiki('Light_pollution'), also: ['Bortle_scale'],
    details: 'Streetlights, buildings and signs send light upward, where air and dust scatter it back as a glow over the whole sky. The glow drowns faint stars and, worst of all, faint, spread-out objects such as the Milky Way, nebulae and galaxies. About 83% of people live under skies brightened this way.',
    tools: ['telescope'],
    sections: [
      { title: 'Measuring the darkness', text: 'In 2001 John Bortle published a 9-step scale, from class 1, a pristine dark sky, to class 9, an inner-city sky where only the brightest stars show. Sky quality meters measure the glow in magnitudes per square arcsecond: about 22 at a dark site, 18 or brighter in a city.' },
      { title: 'What helps and what does not', text: 'The Moon, planets, double stars and bright clusters show well even from a city, so they are good targets there. Nebula filters help with glowing gas clouds, but no filter removes the glow in front of a galaxy. A drive of an hour or two to a darker site often shows more than a bigger telescope would.' },
    ],
    deeper: 'The Telescope and eyepiece tool turns the naked-eye limit into sky brightness with Schaefer’s formula: magnitude 4 for a city, 5 for suburbs and 6 for a dark sky give about 18.0, 19.3 and 20.8 magnitudes per square arcsecond.',
    related: ['limiting-magnitude', 'telescope-filter', 'dark-adaptation', 'seeing'],
  },
  'telescope-mount': {
    source: wiki('Telescope_mount'), also: ['Equatorial_mount', 'Altazimuth_mount', 'Dobsonian_telescope'],
    figure: telescopeMounts,
    details: 'A telescope magnifies every shake. At 100×, a tremble too small to notice in the tube jumps across the view, so the mount matters as much as the optics. It also has to turn smoothly, because the sky keeps moving: at high magnification an object drifts out of view within a minute.',
    tools: ['telescope'],
    sections: [
      { title: 'Altazimuth: up, down and around', text: 'The simplest mount moves like a camera tripod, in altitude, up and down, and azimuth, around. It is intuitive and light, and the Dobsonian rocking box makes it cheap and very stable. Its drawback: stars move along curves across the sky, so following one takes small nudges on both axes.' },
      { title: 'Equatorial: turning with the sky', text: 'An equatorial mount tilts one axis to point at the celestial pole, parallel to Earth’s axis. Turning that one axis then follows a star all night, at a pace a small motor can keep. The price is weight, a counterweight to balance the tube, a setup that must be lined up with the pole, and eyepieces that end up at awkward angles.' },
      { title: 'Computer control', text: 'GoTo mounts of either kind use motors and a database to find thousands of objects at the press of a button and track them. They save time under city skies where few stars show to guide you, but they need power and an alignment on a few stars, and they teach you less about the sky.' },
    ],
    deeper: 'The sky turns 15° per hour, or 15 arcseconds per second at the celestial equator. Long-exposure photography needs an equatorial mount, or an altazimuth mount with a field rotator, because an altazimuth mount slowly rotates the view as it tracks.',
    related: ['telescope', 'reflector', 'field-of-view', 'magnification', 'celestial-sphere', 'observing-gear'],
  },
  finder: {
    source: wiki('Finderscope'),
    details: 'At 50× a telescope shows a patch of sky about two full Moons wide, so aiming it is like finding a house through a drinking straw. A finder is a small sight on the tube, lined up with it. Put the target in the finder first, and it is then in the telescope’s view.',
    sections: [
      { title: 'Two kinds', text: 'A finder scope is a tiny telescope, such as an 8×50, with crosshairs. It shows fainter stars, but it often turns the view upside down, which can be confusing. A reflex finder, such as the Telrad or a red-dot finder, projects a dot or rings onto a clear window without magnifying, so you see the sky as it is with a marker on it.' },
      { title: 'Keeping it aligned', text: 'A finder helps only if it points exactly where the telescope does. Line it up in daylight on a distant chimney or treetop, never anywhere near the Sun, and check it again at night on a bright star. Reflex finders run on small batteries that tend to be empty when you need them.' },
    ],
    related: ['telescope', 'field-of-view', 'magnification', 'observing-gear'],
  },
  'star-diagonal': {
    source: wiki('Star_diagonal'),
    details: 'In a refractor or a Schmidt–Cassegrain the eyepiece sits at the bottom end of the tube. Aimed high in the sky, it would make you crouch on the ground. A diagonal, a mirror or prism set at 45°, turns the light by a right angle so you can look into the eyepiece from a comfortable position.',
    sections: [
      { title: 'The mirror image', text: 'A mirror diagonal reverses the view from left to right, so it no longer matches a star chart unless you flip one of them in your head. Without a diagonal, a telescope turns the view upside down, which hardly matters in space. Diagonals with a roof or Amici prism give a correct image, but they can add a faint line to bright stars.' },
      { title: 'Mirror or prism', text: 'Good mirror diagonals reflect about 99% of the light. Prism diagonals work as well on slow telescopes but can add color on fast ones. Newtonian reflectors need no diagonal, because their eyepiece already sits at the side of the tube near the top.' },
    ],
    related: ['refractor', 'catadioptric', 'reflector', 'eyepiece'],
  },
  collimation: {
    source: wiki('Collimated_beam'),
    details: 'For a sharp image, the mirrors or lenses of a telescope must sit centered on one line. Bumps in transport and changes in temperature slowly push them out of line, and stars that should be crisp points smear into tiny comets or fans. Collimation is the adjustment that brings them back.',
    sections: [
      { title: 'Who needs it', text: 'Newtonian reflectors need it most, especially fast ones around f/4 to f/5, which tolerate very little error; many owners check it before each night out. Schmidt–Cassegrains need it now and then. Most refractors are aligned at the factory and rarely need it at all. It looks fiddly the first time and takes a few minutes once learned.' },
      { title: 'How it is done', text: 'A sight tube, a Cheshire eyepiece or a laser that shines down the tube shows whether the mirrors are centered, and screws behind each mirror adjust them. The final test is a star at high magnification: slightly out of focus, a well-collimated telescope shows round, evenly spaced rings around a centered dark spot.' },
    ],
    related: ['reflector', 'catadioptric', 'refractor', 'focal-ratio', 'resolving-power'],
  },
  'dark-adaptation': {
    source: wiki('Adaptation_(eye)'), also: ['Averted_vision'],
    details: 'Step from a bright room into the dark and you see only a few stars. Your pupils widen within seconds, but the real gain comes from the rods, the cells of the eye that work in dim light, as they slowly rebuild their light-sensitive pigment. After 20–30 minutes you see many times more stars, and your sensitivity keeps rising slowly for up to two hours.',
    sections: [
      { title: 'Guarding it', text: 'A glance at a white phone screen or into car headlights undoes much of it in a moment. Rods hardly respond to deep red light, so observers use dim red flashlights and turn their screens down and red.' },
      { title: 'Averted vision', text: 'The very center of your view has no rods, so the faintest objects vanish when you look straight at them. Looking slightly to one side puts their light on the sensitive area around the center. Experienced observers use this trick all the time; it can make a dim galaxy appear out of nothing.' },
      { title: 'A grey world', text: 'Rods do not see color, so faint nebulae and galaxies look grey even through large telescopes. Only bright ones, such as the Orion Nebula, show a hint of green. The colors in photos are real, but they need a camera’s long exposure to show.' },
    ],
    deeper: 'Cones, the eye’s color cells, adapt in about 9–10 minutes, rods over 20–30 minutes and beyond. The pupil’s widest opening shrinks with age, from about 7 mm in young adults to 5–6 mm in many older people, which raises the lowest useful magnification.',
    related: ['exit-pupil', 'limiting-magnitude', 'light-pollution', 'observing-gear'],
  },
  'telescope-filter': {
    source: wiki('Astronomical_filter'), also: ['Solar_filter'],
    details: 'A filter screws into the eyepiece or covers the front of the telescope and blocks some light while passing the rest. Each kind exists for one job, and none makes a faint object brighter: a filter works by removing more of what you do not want than of what you do.',
    sections: [
      { title: 'Never at the Sun without one', text: 'Looking at the Sun through a telescope or binoculars without a proper filter can blind you in an instant. A safe solar filter covers the whole front of the telescope, before the light is concentrated. Small “sun filters” that screw into an eyepiece can crack from the heat and must never be used.' },
      { title: 'Filters for nebulae', text: 'Glowing gas clouds shine in a few colors, such as the green light of oxygen at 496 and 501 nm. UHC and O III filters pass those colors and block most streetlight, so emission and planetary nebulae stand out from a grey sky. They do not help with galaxies or star clusters, whose light spans every color, and they dim the stars.' },
      { title: 'Moon and planets', text: 'A neutral grey Moon filter cuts the glare of a bright Moon. Colored filters can raise the contrast of some features on planets, at the cost of tinting the whole view.' },
    ],
    deeper: 'O III filters pass about 496–501 nm; UHC filters pass about 484–506 nm, which adds the hydrogen-beta line at 486 nm. Solar film for telescopes passes about 1/100,000 of the light. Hydrogen-alpha solar telescopes pass a single deep red line at 656.3 nm to show prominences and flares.',
    related: ['light-pollution', 'hii_region', 'planetary_nebula', 'sun', 'passband', 'eyepiece'],
  },
  binoculars: {
    source: wiki('Binoculars'),
    details: 'Binoculars are two small telescopes side by side, with prisms that turn the image the right way up. Two numbers describe them: 10×50 means a magnification of 10 and lenses 50 mm wide. They show the sky as you see it, use both eyes, and are many observers’ best first instrument.',
    sections: [
      { title: 'Why start with them', text: 'A wide view of 5–7° makes it easy to find your way, and the Moon’s craters, the four large moons of Jupiter, the Pleiades and the Andromeda Galaxy are all within reach. Binoculars need no setup and no time to cool, and they stay useful after you buy a telescope.' },
      { title: 'Their limits', text: 'Magnifications beyond about 10× are hard to hold steady by hand, so heavier binoculars need a tripod or image stabilization. They are too weak to show Saturn’s rings clearly or to split close double stars. Large astronomy binoculars of 15× to 25× combine the best of both, but at a telescope’s weight and price.' },
    ],
    deeper: 'Exit pupil = aperture ÷ magnification: 7×50 gives about 7 mm, ideal for young, dark-adapted eyes, and 10×50 gives 5 mm. Light gathered compared with the eye: (50 ÷ 7)², about 51 times. Seeing with both eyes also shows slightly fainter objects than with one.',
    related: ['telescope', 'magnification', 'aperture', 'exit-pupil', 'field-of-view', 'observing-gear'],
  },
  'observing-gear': {
    source: wiki('Amateur_astronomy'),
    details: 'You do not need a telescope to begin. Your eyes, a star chart or sky app, warm clothes and a red flashlight are enough to learn the constellations and the bright planets. A telescope adds a lot, but it rewards you most once you know where to point it.',
    tools: ['telescope'],
    sections: [
      { title: 'With a telescope', text: 'Besides the telescope and a steady mount, most observers soon want three eyepieces, for low, medium and high magnification, a finder that is easy to use, and perhaps a Barlow lens. A chair matters more than it sounds: a relaxed observer sees more detail.' },
      { title: 'For a comfortable night', text: 'Nights get cold even in summer, so dress warmer than seems necessary. Dew forms on lenses and correctors on clear nights; a dew shield or a gentle heater keeps it off. Take the telescope out half an hour early so it cools to the night air, and give your eyes the same time to adapt.' },
      { title: 'Common first mistakes', text: 'Buying for magnification instead of aperture and a steady mount: a shaky mount spoils every view. Expecting nebulae to look like colorful photos. Starting with faint galaxies instead of the Moon, planets, bright clusters and double stars, which reward any telescope.' },
    ],
    related: ['telescope', 'binoculars', 'telescope-mount', 'eyepiece', 'finder', 'dark-adaptation', 'telescope-filter', 'constellation'],
  },
}
