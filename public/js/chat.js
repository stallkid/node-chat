function scrollToBottom () {
  var messages = jQuery('#messages');
  var newMessage = messages.children('li:last-child');
  var clientHeight = messages.prop('clientHeight');
  var scrollTop = messages.prop('scrollTop');
  var scrollHeight = messages.prop('scrollHeight');
  var newMessageHeight = newMessage.innerHeight();
  var lastMessageHeight = newMessage.prev().innerHeight();

  if (clientHeight + scrollTop + newMessageHeight + lastMessageHeight >= scrollHeight) {
    messages.scrollTop(scrollHeight);
  }
}

function renderUsers (users) {
  var ol = jQuery('<ol></ol>');
  users.forEach(function (user) {
    ol.append(jQuery('<li></li>').text(user));
  });
  jQuery('#users').html(ol);
}

function renderMessage (message) {
  var formattedTime = moment(message.createdAt).format('h:mm a');
  var template = jQuery('#message-template').html();
  var html = Mustache.render(template, {
    text: message.text,
    from: message.from,
    createdAt: formattedTime
  });
  jQuery('#messages').append(html);
  scrollToBottom();
}

function renderLocationMessage (message) {
  var formattedTime = moment(message.createdAt).format('h:mm a');
  var template = jQuery('#location-message-template').html();
  var html = Mustache.render(template, {
    from: message.from,
    url: message.url,
    createdAt: formattedTime
  });
  jQuery('#messages').append(html);
  scrollToBottom();
}

function requestChat (payload) {
  return fetch('/.netlify/functions/chat', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload)
  }).then(function (response) {
    return response.json().then(function (result) {
      if (!response.ok) {
        var error = new Error(result.error || 'Unable to reach the chat service.');
        error.status = response.status;
        throw error;
      }
      return result;
    });
  });
}

function startNetlifyChat (params) {
  var roomKey = 'node-chat-user-' + params.room;
  var userId = sessionStorage.getItem(roomKey);
  if (!userId) {
    userId = window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2);
    sessionStorage.setItem(roomKey, userId);
  }

  var member = {name: params.name, room: params.room, userId: userId};
  var stopped = false;
  var pollTimer;
  var displayedError = false;

  function poll () {
    if (stopped) {
      return;
    }

    requestChat({
      action: 'poll',
      name: member.name,
      room: member.room,
      userId: member.userId
    }).then(function (result) {
      renderUsers(result.users);
      result.messages.forEach(function (message) {
        if (message.url) {
          renderLocationMessage(message);
        } else {
          renderMessage(message);
        }
      });
      displayedError = false;
      pollTimer = window.setTimeout(poll, 3000);
    }).catch(function (error) {
      if (!displayedError) {
        alert(error.message);
        displayedError = true;
      }
      pollTimer = window.setTimeout(poll, 5000);
    });
  }

  requestChat({
    action: 'join',
    name: member.name,
    room: member.room,
    userId: member.userId
  }).then(function (result) {
    renderMessage(result.welcome);
    poll();
  }).catch(function (error) {
    alert(error.message);
    if (error.status === 400) {
      window.location.href = '/';
    }
  });

  jQuery('#message-form').on('submit', function (event) {
    event.preventDefault();
    var messageTextbox = jQuery('[name=message]');
    var text = messageTextbox.val();
    requestChat({
      action: 'message',
      name: member.name,
      room: member.room,
      userId: member.userId,
      text: text
    }).then(function () {
      messageTextbox.val('');
    }).catch(function (error) {
      alert(error.message);
    });
  });

  jQuery('#send-location').on('click', function () {
    var locationButton = jQuery('#send-location');
    if (!navigator.geolocation) {
      alert('Geolocation not supported by your browser.');
      return;
    }

    locationButton.attr('disabled', 'disabled').text('Sending location...');
    navigator.geolocation.getCurrentPosition(function (position) {
      requestChat({
        action: 'location',
        name: member.name,
        room: member.room,
        userId: member.userId,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      }).catch(function (error) {
        alert(error.message);
      }).then(function () {
        locationButton.removeAttr('disabled').text('Send location');
      });
    }, function () {
      locationButton.removeAttr('disabled').text('Send location');
      alert('Unable to fetch location.');
    });
  });

  window.addEventListener('pagehide', function () {
    stopped = true;
    window.clearTimeout(pollTimer);
    fetch('/.netlify/functions/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        action: 'leave',
        name: member.name,
        room: member.room,
        userId: member.userId
      }),
      keepalive: true
    });
  });
}

function initializeSocketChat () {
  var socket = io();

  socket.on('connect', function () {
    var params = jQuery.deparam(window.location.search);
    socket.emit('join', params, function (error) {
      if (error) {
        alert(error);
        window.location.href = '/';
      }
    });
  });

  socket.on('disconnect', function () {
    console.log('Disconnected from server');
  });

  socket.on('updateUserList', renderUsers);
  socket.on('newMessage', renderMessage);
  socket.on('newLocationMessage', renderLocationMessage);

  jQuery('#message-form').on('submit', function (event) {
    event.preventDefault();
    var messageTextbox = jQuery('[name=message]');
    socket.emit('createMessage', {text: messageTextbox.val()}, function () {
      messageTextbox.val('');
    });
  });

  jQuery('#send-location').on('click', function () {
    var locationButton = jQuery('#send-location');
    if (!navigator.geolocation) {
      alert('Geolocation not supported by your browser.');
      return;
    }

    locationButton.attr('disabled', 'disabled').text('Sending location...');
    navigator.geolocation.getCurrentPosition(function (position) {
      locationButton.removeAttr('disabled').text('Send location');
      socket.emit('createLocationMessage', {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      });
    }, function () {
      locationButton.removeAttr('disabled').text('Send location');
      alert('Unable to fetch location.');
    });
  });
}

function startSocketChat () {
  var script = document.createElement('script');
  script.src = '/socket.io/socket.io.js';
  script.onload = initializeSocketChat;
  script.onerror = function () {
    alert('The chat service could not be loaded.');
  };
  document.head.appendChild(script);
}

var params = jQuery.deparam(window.location.search);
fetch('/.netlify/functions/chat?action=health').then(function (response) {
  if (response.status === 404 &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    startSocketChat();
    return;
  }
  if (!response.ok) {
    throw new Error('Unable to reach the chat service.');
  }
  startNetlifyChat(params);
}).catch(function (error) {
  alert(error.message);
});
