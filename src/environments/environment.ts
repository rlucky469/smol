export const environment = {



  APIURL:"https://ffn-chatbot-premium-backend-production.up.railway.app/",
   APIKEY : 'your_api_key_for_server_to_server_calls',
  production: true,
  loginDomain: 'https://login.fundsforngospremium.com/',
  dashboardDomain: 'https://dashboard.fundsforngospremium.com/',
  grantsDomain: 'https://grants.fundsforngospremium.com/',
  resourcesDomain: 'https://resources.fundsforngospremium.com/',
  coursesDomain: 'https://courses.fundsforngospremium.com/',
  articleDomain: 'https://www4.fundsforngospremium.com/',
  donorProfileDomain: 'https://donordatabase.fundsforngospremium.com/',
  jobDomain: 'https://jobs.fundsforngospremium.com/',
  newsDomain: 'https://resources.fundsforngospremium.com/',
  helpDomain: 'https://help.fundsforngospremium.com/',
  ProposalDomain: 'https://design.fundsforngospremium.com/',
   nodeApiUrl : 'https://research.grantsforus.app/api',
  domain: 'fundsforngospremium.com',
  ErrorMsg: 'Internal Server Error',


  ApiUrl: 'https://core.fundsforngospremium.com/api/',
  ApiUrl1: 'https://core.fundsforngospremium.com/',
  USApiUrl: 'https://us-premium.grantsforus.app/',

  // Chat backend (merged from chat_ai project)
  chatApiUrl: 'https://ffn-chatbot-premium-backend-production.up.railway.app/',
  chatApiKey: 'your_api_key_for_server_to_server_calls',
  // How many chat messages to show at first; scrolling up shows this many more each time.
  chatMessagesPageSize: 10,
  // Messages fetched per chat in one call (API max 500). The API returns the OLDEST messages
  // first, so the whole chat is fetched and the newest ones are shown (see conversation.effects.ts).
  chatMessagesFetchLimit: 500,
  // true = answer appears word by word (POST /chat/stream); false = whole answer at once (POST /chat)
  chatStreaming: false,

  token: '_USR_ACCESSTOKEN_',
  tokenKey: 'NgoUserToken!',
  refreshToken: 'refreshToken',
  user: '_USR_AUTH_',
  userKey: 'NgoUserAuthKey!',
  viwe: '_USR_VIEWTYPE_',
  viweKey: 'NgoviewType!',
  submitUrl: '_Submit_Url_',
  cookieExpTime: 90,

  globalPopupSeen: '_GLOBAL_POPUP_SEEN_', // cookie: "Switch to Global" popup already closed once
  excludedCookieNames: ['_ALRT_PREF_DAY_', 'REMIND_LATER', '_ALRT_PREF_isViewed_', 'Widgets', '_GLOBAL_POPUP_SEEN_'],
  trialUserMsg: 'Upgrade now to save preferences & receive funding alerts via email. Click Upgrade Now button to start',

  USFullSiteSearchUrl: 'https://webapi.grantsforus.app/api/Premium/GetUsGrantsPaging',
  FullSiteSearchUrl: 'https://search.fundsforngospremium.com/api/Search/FullSiteSearch',

  urlObj() {
    return {
      "OP": this.grantsDomain + 'opportunity/op/',
      "FN": this.donorProfileDomain + 'donordatabase/fn/',
      "BL": this.donorProfileDomain + 'donordatabase/bl/',
      "SP": this.resourcesDomain + 'sampleproposal/sp/',
      "DL": this.resourcesDomain + 'download/dl/',
      "VD": this.resourcesDomain + 'trainingvideos/tv/',
      "JB": this.jobDomain + 'jobs/jb/',
      "FA": this.articleDomain + 'article/fa/',
      "NS": this.resourcesDomain + 'news/ns/',
      "CR": this.coursesDomain + 'courses/tc/',
      "US-OP": this.grantsDomain + 'opportunity/us-op/'
    }
  },

  defaultImgPath() {
    return {
      OP: "https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-funding-opportunity.jpg",
      "US-OP": "https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-funding-opportunity.jpg",
      SP: "https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-sample-proposal.png",
      DL: "https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-ebook.png",
      JB: "https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-job.png",
      FA: 'https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-featured-article.jpg',
      CR: '../assets/course.png',
      VD: 'https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-training-video.png'
    }
  },

  cookieKey: 'b14ca5898a4e4133bbce2ea2315a1916',

  defaultImage:  'https://s3.amazonaws.com/cdn.ffnpremium/default-images/default-funding-opportunity.jpg',
  razorPaykey:'rzp_live_RPrsJJvAlEwd89',

}
