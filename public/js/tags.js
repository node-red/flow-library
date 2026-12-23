// eslint-disable-next-line no-unused-vars
const tagger = function () {
    let tags = []

    const tagList = $('ul#add-flow-tags')
    const originalTags = []

    // Tags are user-provided, so must be set as text rather than HTML
    function setEditableTag (li, tag) {
        li.text(tag + ' ').append('<a href="#"><i class="icon icon-remove"></i></a>')
    }

    $('li', tagList).each(function (i, e) {
        const li = $(e)
        const tag = li.attr('tag')
        setEditableTag(li, tag)
        $('a', li).click(function (e) {
            removeTag(tag)
            e.preventDefault()
        })
        tags.push(tag)
        originalTags.push(tag)
    })

    const listInput = $('<li class="tag-input"><input id="add-flow-tags-input" type="text"></input></li>')
    tagList.append(listInput)

    const tagInput = $('#add-flow-tags-input')
    tagList.click(function (e) {
        tagInput.focus()
    })
    tagInput.on('focusin', function (e) {
        tagList.addClass('active')
    })
    tagInput.on('focusout', function (e) {
        tagList.removeClass('active')
        const val = tagInput.val()
        if (val !== '') {
            addTag(val)
            tagInput.val('')
        }
    })
    tagInput.on('keydown', function (e) {
        if (e.which === 32 || (e.which === 188 && !e.shiftKey)) {
            const val = tagInput.val()
            if (val !== '') {
                if (addTag(val)) {
                    tagInput.val('')
                }
            }
            e.preventDefault()
        } else if (e.which === 8) {
            const val = tagInput.val()
            if (val === '') {
                const prevTag = $(this).parent().prev().attr('tag')
                if (prevTag) {
                    removeTag(prevTag)
                }
                e.preventDefault()
            }
        }
    })

    function strip () {
        $('li', tagList).each(function (i, e) {
            const li = $(e)
            if (li.hasClass('tag-input')) {
                li.remove()
            } else {
                const tag = $(li).attr('tag')
                li.text(tag)
            }
        })
    }

    function cancel () {
        $('li', tagList).remove()
        tags = originalTags
        for (const i in tags) {
            tagList.append($('<li>').text(tags[i]).attr('tag', tags[i]))
        }
    }
    function addTag (tag) {
        const i = $.inArray(tag, tags)
        if (i === -1) {
            tags.push(tag)

            const newtag = $('<li>')
            setEditableTag(newtag, tag)
            $(newtag).attr('tag', tag)
            $('a', newtag).click(function (e) {
                removeTag(tag)
                e.preventDefault()
            })
            tagInput.parent().before(newtag)
            return true
        } else {
            const existingTag = $('li', tagList).filter(function () { return $(this).attr('tag') === tag })
            existingTag.css({ borderColor: '#f00', background: '#fcc' })
            window.setTimeout(function () {
                existingTag.css({ borderColor: '#ccc', background: '#f5f5f5' })
            }, 1000)
            return false
        }
    }
    function removeTag (tag) {
        const i = $.inArray(tag, tags)
        if (i !== -1) {
            tags.splice(i, 1)

            $('li', tagList).each(function (i, e) {
                if ($(e).attr('tag') === tag) {
                    e.remove()
                }
            })
        }
    }
    return {
        add: addTag,
        remove: removeTag,
        get: function () { return tags },
        strip,
        cancel
    }
}
